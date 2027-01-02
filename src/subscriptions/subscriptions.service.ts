import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Subscription } from './entities/subscription.entity.js';
import { PremiumPlan } from './entities/premium-plan.entity.js';
import { Payment } from '../payments/entities/payment.entity.js';
import { SubscriptionStatus } from '../common/enums/subscription-status.enum.js';
import { PaymentStatus } from '../common/enums/payment-status.enum.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { StripeService } from '../payments/stripe.service.js';
import { actorOf } from '../audit-logs/actor.js';
import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';
import { hasPremium, isStripeId } from './premium-period.js';

export interface CurrencyRevenue {
  currency: string;
  /** Payments received minus refunds. */
  total: number;
  refunded: number;
  /** What the running subscriptions that will renew bring in each month. */
  monthlyRecurring: number;
}

@Injectable()
export class SubscriptionsService {
  private readonly logger = new Logger(SubscriptionsService.name);

  constructor(
    @InjectRepository(Subscription)
    private readonly subscriptionRepository: Repository<Subscription>,
    @InjectRepository(PremiumPlan)
    private readonly planRepository: Repository<PremiumPlan>,
    @InjectRepository(Payment)
    private readonly paymentRepository: Repository<Payment>,
    private readonly auditLogsService: AuditLogsService,
    private readonly stripeService: StripeService,
  ) {}

  /**
   * Cancelling only in our database left the real Stripe subscription
   * running, so the student kept being charged (and renewal webhooks
   * re-activated Premium). Demo subscriptions have no Stripe counterpart.
   */
  private async cancelInStripe(subscription: Subscription, atPeriodEnd: boolean): Promise<void> {
    const stripeId = subscription.stripeSubscriptionId;
    if (isStripeId(stripeId)) {
      await this.stripeService.cancelSubscription(stripeId, atPeriodEnd);
    }
  }

  /** Stops the charges now. Premium goes on until the paid period ends if `atPeriodEnd`. */
  private async cancel(subscription: Subscription, atPeriodEnd: boolean): Promise<Subscription> {
    await this.cancelInStripe(subscription, atPeriodEnd);

    subscription.cancelAtPeriodEnd = atPeriodEnd;
    subscription.canceledAt = new Date();
    if (!atPeriodEnd) {
      subscription.status = SubscriptionStatus.CANCELED;
      subscription.endedAt = subscription.canceledAt;
    }
    return this.subscriptionRepository.save(subscription);
  }

  /**
   * For an account that an admin closes: nobody could cancel it any more, so Stripe would
   * go on charging the card. Everything ends at once with `now`, for an account about to be
   * erased. Otherwise the paid time stays, in case the account comes back.
   */
  async stopBilling(userId: string, admin: AuthenticatedUser, { now = false } = {}): Promise<void> {
    const subscriptions = await this.subscriptionRepository.find({
      where: { userId, status: In([SubscriptionStatus.ACTIVE, SubscriptionStatus.PAST_DUE]) },
    });
    for (const subscription of subscriptions) {
      const atPeriodEnd = !now && subscription.status === SubscriptionStatus.ACTIVE;
      if (atPeriodEnd && subscription.cancelAtPeriodEnd) continue;
      await this.cancel(subscription, atPeriodEnd);
      await this.auditLogsService.log({
        ...actorOf(admin),
        action: 'SUBSCRIPTION_CANCELED',
        entityName: 'Subscription',
        entityId: subscription.id,
        newValues: { userId, cancelAtPeriodEnd: atPeriodEnd, canceledAt: subscription.canceledAt },
      });
    }
  }

  /** `stopBilling` for after the account was changed, which a Stripe outage must not undo. */
  async stopBillingAfterChange(userId: string, admin: AuthenticatedUser): Promise<void> {
    try {
      await this.stopBilling(userId, admin);
    } catch (error) {
      this.logger.error(`Could not stop the subscription of user ${userId}: ${String(error)}`);
      throw new BadRequestException(
        'The account was changed, but its Premium subscription could not be cancelled. Cancel it under Subscriptions.',
      );
    }
  }

  /**
   * Get student's current subscription
   */
  async getStudentSubscription(userId: string): Promise<Subscription | null> {
    return await this.subscriptionRepository.findOne({
      where: { userId },
      relations: { plan: true },
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * Student cancel subscription (cancels at end of billing cycle). After a failed payment
   * there is no paid time left, so it ends at once and the student can subscribe again.
   */
  async cancelStudentSubscription(userId: string): Promise<Subscription> {
    const subscription = await this.subscriptionRepository.findOne({
      where: { userId, status: In([SubscriptionStatus.ACTIVE, SubscriptionStatus.PAST_DUE]) },
      relations: { plan: true },
      order: { createdAt: 'DESC' },
    });

    if (!subscription) {
      throw new NotFoundException('No active Premium subscription found to cancel.');
    }

    const atPeriodEnd = subscription.status === SubscriptionStatus.ACTIVE;
    const saved = await this.cancel(subscription, atPeriodEnd);

    await this.auditLogsService.log({
      actorId: userId,
      actorRole: 'STUDENT',
      action: 'SUBSCRIPTION_CANCELED',
      entityName: 'Subscription',
      entityId: subscription.id,
      newValues: { cancelAtPeriodEnd: atPeriodEnd, canceledAt: subscription.canceledAt },
    });

    return saved;
  }

  /**
   * Admin: List all subscriptions with pagination
   */
  async findAllAdmin(query: { status?: SubscriptionStatus; page?: number; limit?: number }): Promise<{
    data: Subscription[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const qb = this.subscriptionRepository.createQueryBuilder('s')
      .leftJoinAndSelect('s.user', 'u')
      .leftJoinAndSelect('s.plan', 'p');

    if (query.status) {
      qb.andWhere('s.status = :status', { status: query.status });
    }

    qb.orderBy('s.createdAt', 'DESC');
    qb.skip(skip).take(limit);

    const [data, total] = await qb.getManyAndCount();
    return { data, total, page, limit };
  }

  async findOneAdmin(id: string): Promise<Subscription> {
    const sub = await this.subscriptionRepository.findOne({
      where: { id },
      relations: { user: true, plan: true },
    });

    if (!sub) {
      throw new NotFoundException(`Subscription with ID "${id}" was not found.`);
    }

    return sub;
  }

  /**
   * Admin: Force cancel a subscription immediately
   */
  async cancelAdmin(id: string, adminId: string, adminEmail?: string): Promise<Subscription> {
    const sub = await this.findOneAdmin(id);

    const saved = await this.cancel(sub, false);

    await this.auditLogsService.log({
      actorId: adminId,
      actorEmail: adminEmail,
      actorRole: 'ADMIN',
      action: 'ADMIN_FORCE_CANCEL_SUBSCRIPTION',
      entityName: 'Subscription',
      entityId: sub.id,
      newValues: { status: SubscriptionStatus.CANCELED },
    });

    return saved;
  }

  /**
   * Admin: Platform Billing & Subscription Analytics Overview
   */
  async getAnalyticsOverview(): Promise<{
    /** Amounts in different currencies cannot be added up, so there is one entry for each. */
    revenue: CurrencyRevenue[];
    activeSubscribers: number;
    totalSubscribers: number;
    successfulPayments: number;
    failedPayments: number;
  }> {
    const active = (
      await this.subscriptionRepository.find({
        where: { status: SubscriptionStatus.ACTIVE },
        relations: { plan: true },
      })
    ).filter((subscription) => hasPremium(subscription));

    const totalSubscribers = await this.subscriptionRepository.count();

    // Payments aggregation
    const payments = await this.paymentRepository.find();
    let successfulPayments = 0;
    let failedPayments = 0;
    const byCurrency = new Map<string, CurrencyRevenue>();
    const revenueIn = (code: string): CurrencyRevenue => {
      const currency = code.toUpperCase();
      const entry = byCurrency.get(currency) ?? {
        currency,
        total: 0,
        refunded: 0,
        monthlyRecurring: 0,
      };
      byCurrency.set(currency, entry);
      return entry;
    };

    for (const p of payments) {
      if (p.status === PaymentStatus.SUCCEEDED) {
        revenueIn(p.currency).total += Number(p.amount);
        successfulPayments += 1;
      } else if (p.status === PaymentStatus.FAILED) {
        failedPayments += 1;
      } else if (p.status === PaymentStatus.REFUNDED || p.status === PaymentStatus.PARTIALLY_REFUNDED) {
        const revenue = revenueIn(p.currency);
        revenue.total += Number(p.amount) - Number(p.refundedAmount);
        revenue.refunded += Number(p.refundedAmount);
      }
    }

    for (const { plan, cancelAtPeriodEnd } of active) {
      // A cancelled one will not be paid again.
      if (!cancelAtPeriodEnd) {
        revenueIn(plan.currency).monthlyRecurring += Number(plan.price);
      }
    }

    const cents = (amount: number) => Number(amount.toFixed(2));
    return {
      revenue: [...byCurrency.values()]
        .sort((a, b) => a.currency.localeCompare(b.currency))
        .map(({ currency, total, refunded, monthlyRecurring }) => ({
          currency,
          total: cents(total),
          refunded: cents(refunded),
          monthlyRecurring: cents(monthlyRecurring),
        })),
      activeSubscribers: active.length,
      totalSubscribers,
      successfulPayments,
      failedPayments,
    };
  }
}
