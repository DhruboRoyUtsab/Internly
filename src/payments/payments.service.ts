import { hasPremium, isStripeId } from '../subscriptions/premium-period.js';
import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager, In, Not } from 'typeorm';
import { Payment } from './entities/payment.entity.js';
import { StripeEvent } from './entities/stripe-event.entity.js';
import { Subscription } from '../subscriptions/entities/subscription.entity.js';
import { PremiumPlan } from '../subscriptions/entities/premium-plan.entity.js';
import { User } from '../users/entities/user.entity.js';
import { StripeService } from './stripe.service.js';
import { SubscriptionsService } from '../subscriptions/subscriptions.service.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import type { CreateAuditLogParams } from '../audit-logs/audit-logs.service.js';
import { PaymentStatus } from '../common/enums/payment-status.enum.js';
import { SubscriptionStatus } from '../common/enums/subscription-status.enum.js';
import { CreateCheckoutSessionDto } from './dto/create-checkout-session.dto.js';
import { QueryPaymentsDto } from './dto/query-payments.dto.js';
import { RefundPaymentDto } from './dto/refund-payment.dto.js';
import { allowedOrigins } from '../common/utils/http-config.js';
import Stripe from 'stripe';

/**
 * Newer Stripe API versions moved invoice.subscription to
 * invoice.parent.subscription_details.subscription; support both.
 */
function invoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const inv = invoice as any;
  const sub = inv.parent?.subscription_details?.subscription ?? inv.subscription;
  if (!sub) return null;
  return typeof sub === 'string' ? sub : (sub.id ?? null);
}

function monthAfter(start: Date): Date {
  const end = new Date(start);
  end.setMonth(end.getMonth() + 1);
  return end;
}

/** Now, or the end of what is already paid if that is later. */
const paidOrNow = (paidUntil?: Date | null) =>
  new Date(Math.max(Date.now(), paidUntil?.getTime() ?? 0));

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectRepository(Payment)
    private readonly paymentRepository: Repository<Payment>,
    @InjectRepository(StripeEvent)
    private readonly stripeEventRepository: Repository<StripeEvent>,
    @InjectRepository(Subscription)
    private readonly subscriptionRepository: Repository<Subscription>,
    @InjectRepository(PremiumPlan)
    private readonly planRepository: Repository<PremiumPlan>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly stripeService: StripeService,
    private readonly auditLogsService: AuditLogsService,
    private readonly dataSource: DataSource,
    private readonly subscriptionsService: SubscriptionsService,
  ) {}

  /**
   * 1. Create a Stripe Checkout Session for student subscription
   */
  async createCheckoutSession(
    userId: string,
    dto: CreateCheckoutSessionDto,
  ): Promise<{ sessionId: string; url: string }> {
    const user = await this.findBuyer(userId);
    const plan = await this.findPlanOnSale(dto.planId);

    this.assertCanSubscribe(
      await this.subscriptionRepository.findOne({
        where: { userId },
        order: { createdAt: 'DESC' },
      }),
    );

    const successUrl = this.returnUrl(dto.successUrl, '/payment/success');
    const cancelUrl = this.returnUrl(dto.cancelUrl, '/payment/cancel');

    return await this.stripeService.createCheckoutSession({
      userId: user.id,
      userEmail: user.email,
      planId: plan.id,
      planName: plan.name,
      price: Number(plan.price),
      currency: plan.currency,
      successUrl,
      cancelUrl,
    });
  }

  /** Business rule: unverified students cannot subscribe. */
  private async findBuyer(userId: string): Promise<User> {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException(`User with ID "${userId}" not found.`);
    }
    if (!user.emailVerified) {
      throw new BadRequestException(
        'Email verification required before subscribing to Premium.',
      );
    }
    return user;
  }

  /** Without an id, the cheapest plan on sale. */
  private async findPlanOnSale(planId?: string): Promise<PremiumPlan> {
    const plan = await this.planRepository.findOne({
      where: { ...(planId ? { id: planId } : {}), isActive: true },
      order: { price: 'ASC' },
    });
    if (!plan) {
      throw new NotFoundException(
        planId
          ? `Active premium plan with ID "${planId}" not found.`
          : 'No active Premium plan found.',
      );
    }
    return plan;
  }

  private assertCanSubscribe(existing: Subscription | null): void {
    // Stripe may still charge the card for this one, so a second would be paid twice.
    if (existing?.status === SubscriptionStatus.PAST_DUE) {
      throw new ConflictException(
        'Your last payment failed. Cancel that subscription first, then subscribe again.',
      );
    }
    if (hasPremium(existing)) {
      throw new ConflictException('You already have an active Premium subscription.');
    }
  }

  /** Only to our own website: Stripe would send the student to any other address too. */
  private returnUrl(wanted: string | undefined, path: string): string {
    const websites = allowedOrigins(process.env.FRONTEND_URL);
    if (!wanted) return `${websites[0]}${path}`;
    if (!websites.includes(new URL(wanted).origin)) {
      throw new BadRequestException('The return address must be on the Internly website.');
    }
    return wanted;
  }

  /** Payments of one student wait for each other, so two at once cannot both go through. */
  private async lockStudent(manager: EntityManager, userId: string): Promise<void> {
    await manager.findOne(User, {
      where: { id: userId },
      lock: { mode: 'for_no_key_update' },
    });
  }

  /**
   * 1.5 Built-In 1-Click Demo Payment System (Simulates $4.99 payment without needing real Stripe keys)
   * Runs the exact multi-table transaction:
   * Updates Subscription -> Creates Payment -> Writes stripe_events idempotency record -> Writes AuditLog
   */
  async processDemoPayment(
    userId: string,
    dto: { planId?: string },
  ): Promise<{
    success: boolean;
    message: string;
    subscription: Subscription;
    payment: Payment;
  }> {
    // With a real Stripe key configured this would hand out Premium for free.
    if (!this.stripeService.isDemoMode) {
      throw new ForbiddenException(
        'Demo payments are disabled because real Stripe payments are configured. Use /payments/checkout-session.',
      );
    }

    const user = await this.findBuyer(userId);
    const plan = await this.findPlanOnSale(dto.planId);

    const now = new Date();
    const periodEnd = new Date();
    periodEnd.setDate(periodEnd.getDate() + 30);

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      await this.lockStudent(queryRunner.manager, user.id);
      let subscription = await queryRunner.manager.findOne(Subscription, {
        where: { userId: user.id },
        order: { createdAt: 'DESC' },
      });
      this.assertCanSubscribe(subscription);

      const oldStatus = subscription?.status ?? null;
      const demoSubId = `sub_demo_${Date.now()}`;
      const demoSessionId = `cs_demo_${Date.now()}`;
      const demoPaymentIntentId = `pi_demo_${Date.now()}`;
      const demoEventId = `evt_demo_${Date.now()}`;

      if (!subscription) {
        subscription = queryRunner.manager.create(Subscription, {
          userId: user.id,
          planId: plan.id,
          status: SubscriptionStatus.ACTIVE,
          stripeSubscriptionId: demoSubId,
          stripeCustomerId: `cus_demo_${user.id.slice(0, 8)}`,
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
          cancelAtPeriodEnd: false,
        });
      } else {
        subscription.planId = plan.id;
        subscription.status = SubscriptionStatus.ACTIVE;
        subscription.stripeSubscriptionId = subscription.stripeSubscriptionId ?? demoSubId;
        subscription.currentPeriodStart = now;
        subscription.currentPeriodEnd = periodEnd;
        subscription.cancelAtPeriodEnd = false;
        subscription.canceledAt = null;
        subscription.endedAt = null;
      }

      subscription = await queryRunner.manager.save(subscription);

      const payment = queryRunner.manager.create(Payment, {
        userId: user.id,
        subscriptionId: subscription.id,
        amount: Number(plan.price),
        currency: plan.currency,
        status: PaymentStatus.SUCCEEDED,
        stripePaymentIntentId: demoPaymentIntentId,
        stripeCheckoutSessionId: demoSessionId,
        paymentMethod: 'card (demo simulation)',
        receiptUrl: `https://internly.test/receipts/${demoPaymentIntentId}`,
      });

      const savedPayment = await queryRunner.manager.save(payment);

      const stripeEvent = queryRunner.manager.create(StripeEvent, {
        id: demoEventId,
        type: 'checkout.session.completed',
        status: 'PROCESSED',
        payload: {
          id: demoEventId,
          type: 'checkout.session.completed',
          simulation: true,
          amount: Number(plan.price),
          userId: user.id,
          planId: plan.id,
        },
        processedAt: now,
      });

      await queryRunner.manager.save(stripeEvent);
      await queryRunner.commitTransaction();

      // After the commit: a payment that was rolled back must not be in the audit log.
      await this.auditLogsService.log({
        actorId: user.id,
        actorEmail: user.email,
        actorRole: 'STUDENT',
        action: 'DEMO_SUBSCRIPTION_ACTIVATED',
        entityName: 'Subscription',
        entityId: subscription.id,
        oldValues: { status: oldStatus },
        newValues: {
          status: SubscriptionStatus.ACTIVE,
          planId: plan.id,
          price: plan.price,
          periodEnd,
        },
      });

      return {
        success: true,
        message: 'Demo payment completed successfully! Premium subscription is now ACTIVE for 30 days.',
        subscription,
        payment: savedPayment,
      };
    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  /**
   * 2. Webhook Processor with Idempotency & Database Transaction
   */
  async handleWebhook(rawBody: Buffer | string, signature: string): Promise<{ received: boolean; message?: string }> {
    const event = this.stripeService.constructWebhookEvent(rawBody, signature);
    const eventId = event.id;

    // --- IDEMPOTENCY CHECK ---
    const existingEvent = await this.stripeEventRepository.findOne({ where: { id: eventId } });
    if (existingEvent && existingEvent.status === 'PROCESSED') {
      this.logger.log(`Stripe event ${eventId} already processed. Skipping (Idempotent).`);
      return { received: true, message: 'Event already processed' };
    }

    // Record incoming event
    let recordedEvent = existingEvent;
    if (!recordedEvent) {
      recordedEvent = this.stripeEventRepository.create({
        id: eventId,
        type: event.type,
        status: 'PENDING',
        payload: event as any,
      });
      await this.stripeEventRepository.save(recordedEvent);
    }

    // Process event inside a database transaction
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      let audit: CreateAuditLogParams | undefined;
      switch (event.type) {
        case 'checkout.session.completed': {
          const session = event.data.object as Stripe.Checkout.Session;
          audit = await this.processCheckoutSessionCompleted(session, queryRunner);
          break;
        }

        case 'invoice.payment_succeeded': {
          const invoice = event.data.object as Stripe.Invoice;
          audit = await this.processInvoicePaymentSucceeded(invoice, queryRunner);
          break;
        }

        case 'invoice.payment_failed': {
          const invoice = event.data.object as Stripe.Invoice;
          await this.processInvoicePaymentFailed(invoice, queryRunner);
          break;
        }

        case 'customer.subscription.deleted': {
          const subscription = event.data.object as Stripe.Subscription;
          audit = await this.processSubscriptionDeleted(subscription, queryRunner);
          break;
        }

        default:
          this.logger.log(`Unhandled Stripe event type: ${event.type}`);
      }

      // Mark event as PROCESSED
      recordedEvent.status = 'PROCESSED';
      recordedEvent.processedAt = new Date();
      await queryRunner.manager.save(recordedEvent);

      await queryRunner.commitTransaction();
      // After the commit: a change that was rolled back must not be in the audit log.
      if (audit) await this.auditLogsService.log(audit);
      return { received: true };
    } catch (err: any) {
      await queryRunner.rollbackTransaction();
      recordedEvent.status = 'FAILED';
      recordedEvent.errorMessage = err.message;
      await this.stripeEventRepository.save(recordedEvent);

      this.logger.error(`Error processing Stripe event ${eventId}: ${err.message}`);
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  private async processCheckoutSessionCompleted(
    session: Stripe.Checkout.Session,
    queryRunner: any,
  ): Promise<CreateAuditLogParams | undefined> {
    const userId = session.metadata?.userId;
    const planId = session.metadata?.planId;

    if (!userId || !planId) {
      this.logger.warn(`Checkout session ${session.id} missing userId or planId in metadata.`);
      return;
    }

    const plan = await queryRunner.manager.findOne(PremiumPlan, { where: { id: planId } });
    const now = new Date();

    // 1. Create or update Subscription to ACTIVE
    await this.lockStudent(queryRunner.manager, userId);
    let subscription = await queryRunner.manager.findOne(Subscription, {
      where: { userId },
      order: { createdAt: 'DESC' },
    });

    const oldStatus = subscription?.status ?? null;
    const running = hasPremium(subscription);
    const oldStripeId: string | null = subscription?.stripeSubscriptionId ?? null;
    const newStripeId = (session.subscription as string) ?? null;
    if (running && newStripeId && newStripeId === oldStripeId) {
      this.logger.log(`Checkout session ${session.id} was already processed.`);
      return;
    }

    // A student can pay in two checkouts that were open at the same time. Both months count,
    // but only one subscription may go on charging the card.
    const keepOld = running && isStripeId(oldStripeId) && !subscription.cancelAtPeriodEnd;
    if (
      oldStripeId &&
      isStripeId(oldStripeId) &&
      newStripeId &&
      newStripeId !== oldStripeId &&
      oldStatus !== SubscriptionStatus.CANCELED
    ) {
      await this.stripeService.cancelSubscription(keepOld ? newStripeId : oldStripeId, false);
    }
    const periodEnd = monthAfter(paidOrNow(running ? subscription.currentPeriodEnd : null));

    if (!subscription) {
      subscription = queryRunner.manager.create(Subscription, {
        userId,
        planId,
        status: SubscriptionStatus.ACTIVE,
        stripeSubscriptionId: newStripeId,
        stripeCustomerId: (session.customer as string) ?? null,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
      });
    } else if (keepOld) {
      subscription.currentPeriodEnd = periodEnd;
    } else {
      subscription.planId = planId;
      subscription.status = SubscriptionStatus.ACTIVE;
      subscription.stripeSubscriptionId = newStripeId ?? oldStripeId;
      subscription.stripeCustomerId = (session.customer as string) ?? subscription.stripeCustomerId;
      subscription.currentPeriodStart = now;
      subscription.currentPeriodEnd = periodEnd;
      subscription.cancelAtPeriodEnd = false;
      subscription.canceledAt = null;
      subscription.endedAt = null;
    }

    subscription = await queryRunner.manager.save(subscription);

    // 2. Record Payment
    const payment = queryRunner.manager.create(Payment, {
      userId,
      subscriptionId: subscription.id,
      // What Stripe charged. The plan can have a new price since the checkout was opened.
      amount: session.amount_total != null ? session.amount_total / 100 : Number(plan?.price ?? 4.99),
      currency: session.currency?.toUpperCase() ?? plan?.currency ?? 'USD',
      status: PaymentStatus.SUCCEEDED,
      stripePaymentIntentId: (session.payment_intent as string) ?? null,
      // payment_intent is null for subscriptions. A refund finds it through the invoice.
      stripeInvoiceId: (session.invoice as string) ?? null,
      stripeCheckoutSessionId: session.id,
      paymentMethod: 'card',
    });

    await queryRunner.manager.save(payment);

    // 3. Audit log
    return {
      actorId: userId,
      actorRole: 'STUDENT',
      action: keepOld ? 'SUBSCRIPTION_EXTENDED' : 'SUBSCRIPTION_ACTIVATED',
      entityName: 'Subscription',
      entityId: subscription.id,
      oldValues: { status: oldStatus },
      newValues: { status: SubscriptionStatus.ACTIVE, planId, price: payment.amount, periodEnd },
    };
  }

  /**
   * The subscription an invoice belongs to, read after locking the student: two webhooks
   * about the same invoice can arrive at the same moment.
   */
  private async lockSubscription(
    manager: EntityManager,
    invoice: Stripe.Invoice,
  ): Promise<Subscription | null> {
    const stripeSubscriptionId = invoiceSubscriptionId(invoice);
    if (!stripeSubscriptionId) return null;
    const find = () => manager.findOne(Subscription, { where: { stripeSubscriptionId } });
    const found = await find();
    if (!found) return null;
    await this.lockStudent(manager, found.userId);
    return find();
  }

  private async processInvoicePaymentSucceeded(
    invoice: Stripe.Invoice,
    queryRunner: any,
  ): Promise<CreateAuditLogParams | undefined> {
    // The first invoice of a new subscription is already recorded by
    // checkout.session.completed; recording it again double-counts revenue.
    if ((invoice as any).billing_reason === 'subscription_create') return;

    const subscription = await this.lockSubscription(queryRunner.manager, invoice);
    if (!subscription) return;

    // Stripe charges a little late. Counted from now, every month would start later.
    const { currentPeriodEnd } = subscription;
    const periodEnd = monthAfter(
      hasPremium(subscription) && currentPeriodEnd ? currentPeriodEnd : paidOrNow(currentPeriodEnd),
    );

    subscription.status = SubscriptionStatus.ACTIVE;
    subscription.currentPeriodEnd = periodEnd;
    await queryRunner.manager.save(subscription);

    const payment = queryRunner.manager.create(Payment, {
      userId: subscription.userId,
      subscriptionId: subscription.id,
      amount: ((invoice.amount_paid ?? 499) / 100),
      currency: invoice.currency?.toUpperCase() ?? 'USD',
      status: PaymentStatus.SUCCEEDED,
      stripePaymentIntentId: (invoice as any).payment_intent as string ?? null,
      stripeInvoiceId: invoice.id,
      paymentMethod: 'card',
      receiptUrl: (invoice as any).hosted_invoice_url ?? null,
    });

    await queryRunner.manager.save(payment);

    return {
      actorId: subscription.userId,
      actorRole: 'SYSTEM',
      action: 'SUBSCRIPTION_RENEWED',
      entityName: 'Subscription',
      entityId: subscription.id,
      newValues: { periodEnd, amountPaid: payment.amount },
    };
  }

  private async processInvoicePaymentFailed(
    invoice: Stripe.Invoice,
    queryRunner: any,
  ) {
    const subscription = await this.lockSubscription(queryRunner.manager, invoice);

    if (subscription && subscription.status !== SubscriptionStatus.CANCELED) {
      // Webhooks can arrive in any order: this can be an earlier try of an invoice that is
      // paid by now.
      const paid = await queryRunner.manager.findOne(Payment, {
        where: { stripeInvoiceId: invoice.id, status: Not(PaymentStatus.FAILED) },
      });
      if (paid) return;

      subscription.status = SubscriptionStatus.PAST_DUE;
      await queryRunner.manager.save(subscription);

      const payment = queryRunner.manager.create(Payment, {
        userId: subscription.userId,
        subscriptionId: subscription.id,
        amount: ((invoice.amount_due ?? 499) / 100),
        currency: invoice.currency?.toUpperCase() ?? 'USD',
        status: PaymentStatus.FAILED,
        stripeInvoiceId: invoice.id,
        failureReason: 'Payment attempt failed by card issuer',
      });

      await queryRunner.manager.save(payment);
    }
  }

  private async processSubscriptionDeleted(
    stripeSub: Stripe.Subscription,
    queryRunner: any,
  ): Promise<CreateAuditLogParams | undefined> {
    const subscription = await queryRunner.manager.findOne(Subscription, {
      where: { stripeSubscriptionId: stripeSub.id },
    });

    if (!subscription) return;

    subscription.status = SubscriptionStatus.CANCELED;
    subscription.endedAt = new Date();
    await queryRunner.manager.save(subscription);

    return {
      actorId: subscription.userId,
      actorRole: 'SYSTEM',
      action: 'SUBSCRIPTION_EXPIRED',
      entityName: 'Subscription',
      entityId: subscription.id,
      newValues: { status: SubscriptionStatus.CANCELED },
    };
  }

  /**
   * 3. Student Billing History
   */
  async findUserPayments(userId: string): Promise<Payment[]> {
    return await this.paymentRepository.find({
      where: { userId },
      relations: { subscription: true },
      order: { createdAt: 'DESC' },
    });
  }

  async findOne(id: string): Promise<Payment> {
    const payment = await this.paymentRepository.findOne({
      where: { id },
      relations: { user: true, subscription: true },
    });

    if (!payment) {
      throw new NotFoundException(`Payment record with ID "${id}" was not found.`);
    }

    return payment;
  }

  /**
   * 4. Admin Payment Management
   */
  async findAllAdmin(query: QueryPaymentsDto): Promise<{
    data: Payment[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const qb = this.paymentRepository.createQueryBuilder('p')
      .leftJoinAndSelect('p.user', 'u')
      .leftJoinAndSelect('p.subscription', 's');

    if (query.status) {
      qb.andWhere('p.status = :status', { status: query.status });
    }
    if (query.userId) {
      qb.andWhere('p.userId = :userId', { userId: query.userId });
    }

    qb.orderBy('p.createdAt', 'DESC');
    qb.skip(skip).take(limit);

    const [data, total] = await qb.getManyAndCount();
    return { data, total, page, limit };
  }

  /**
   * 5. Admin Refund Processing with Database Transaction & Audit Log
   */
  async refundPayment(
    paymentId: string,
    dto: RefundPaymentDto,
    adminId: string,
    adminEmail?: string,
  ): Promise<Payment> {
    // The row stays locked until the refund is saved. A second refund at the same moment
    // waits, and then sees what is left.
    const { oldStatus, alreadyRefunded } = await this.dataSource.transaction((manager) =>
      this.refundLocked(manager, paymentId, dto),
    );
    const payment = await this.findOne(paymentId);

    // Record audit log
    await this.auditLogsService.log({
      actorId: adminId,
      actorEmail: adminEmail,
      actorRole: 'ADMIN',
      action: 'PAYMENT_REFUNDED',
      entityName: 'Payment',
      entityId: payment.id,
      oldValues: { status: oldStatus, refundedAmount: alreadyRefunded },
      newValues: {
        status: payment.status,
        refundedAmount: Number(payment.refundedAmount),
        reason: dto.reason,
      },
    });

    if (payment.status === PaymentStatus.REFUNDED) {
      await this.endRefundedSubscription(payment, adminId, adminEmail);
    }

    return payment;
  }

  /** Sends the money back and saves it. Runs inside a transaction. */
  private async refundLocked(
    manager: EntityManager,
    paymentId: string,
    dto: RefundPaymentDto,
  ): Promise<{ oldStatus: PaymentStatus; alreadyRefunded: number }> {
    const payment = await manager.findOne(Payment, {
      where: { id: paymentId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!payment) {
      throw new NotFoundException(`Payment record with ID "${paymentId}" was not found.`);
    }
    if (payment.status === PaymentStatus.REFUNDED) {
      throw new BadRequestException('Payment is already fully refunded.');
    }
    if (
      payment.status !== PaymentStatus.SUCCEEDED &&
      payment.status !== PaymentStatus.PARTIALLY_REFUNDED
    ) {
      throw new BadRequestException(`Only successful payments can be refunded (status is ${payment.status}).`);
    }

    // Limit by what is left, so repeated partial refunds can't exceed the payment.
    const alreadyRefunded = Number(payment.refundedAmount ?? 0);
    const remaining = Math.round((Number(payment.amount) - alreadyRefunded) * 100) / 100;
    const refundAmount = dto.amount ?? remaining;
    if (refundAmount <= 0 || refundAmount > remaining) {
      throw new BadRequestException(`Refund amount must be between 0.01 and ${remaining.toFixed(2)}`);
    }

    if (!payment.stripePaymentIntentId && !this.stripeService.isDemoMode) {
      payment.stripePaymentIntentId = await this.stripeService.findPaymentIntent({
        invoiceId: payment.stripeInvoiceId,
        checkoutSessionId: payment.stripeCheckoutSessionId,
      });
      if (!payment.stripePaymentIntentId) {
        throw new BadRequestException(
          'Stripe has no payment for this record, so nothing was refunded.',
        );
      }
    }

    // Call Stripe to process the refund
    if (payment.stripePaymentIntentId) {
      await this.stripeService.processRefund({
        paymentIntentId: payment.stripePaymentIntentId,
        amount: refundAmount,
        reason: dto.reason,
      });
    }

    const oldStatus = payment.status;
    const totalRefunded = Math.round((alreadyRefunded + refundAmount) * 100) / 100;
    const isFullRefund = totalRefunded >= Number(payment.amount);

    payment.refundedAmount = totalRefunded;
    payment.status = isFullRefund ? PaymentStatus.REFUNDED : PaymentStatus.PARTIALLY_REFUNDED;
    payment.refundReason = dto.reason ?? 'Admin requested refund';

    await manager.save(payment);
    return { oldStatus, alreadyRefunded };
  }

  /**
   * A full refund ends Premium at once, here and in Stripe. Not when a later payment still
   * covers the current period: then an old month was refunded.
   */
  private async endRefundedSubscription(
    payment: Payment,
    adminId: string,
    adminEmail?: string,
  ): Promise<void> {
    const { subscription } = payment;
    if (
      !subscription ||
      subscription.status === SubscriptionStatus.CANCELED ||
      subscription.status === SubscriptionStatus.EXPIRED
    ) {
      return;
    }
    const paid = await this.paymentRepository.find({
      where: {
        subscriptionId: subscription.id,
        status: In([PaymentStatus.SUCCEEDED, PaymentStatus.PARTIALLY_REFUNDED]),
      },
    });
    if (paid.some((other) => other.createdAt > payment.createdAt)) return;

    try {
      await this.subscriptionsService.cancelAdmin(subscription.id, adminId, adminEmail);
    } catch (err: any) {
      this.logger.error(`Refunded payment ${payment.id}, but cancelling failed: ${err.message}`);
      throw new BadRequestException(
        'The payment was refunded, but the subscription could not be cancelled. Cancel it under Subscriptions.',
      );
    }
  }
}
