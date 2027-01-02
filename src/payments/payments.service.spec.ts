import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PaymentsService } from './payments.service.js';
import { PaymentStatus } from '../common/enums/payment-status.enum.js';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { SubscriptionStatus } from '../common/enums/subscription-status.enum.js';

describe('PaymentsService', () => {
  let service: PaymentsService;
  let mockPaymentRepo: any;
  let mockStripeEventRepo: any;
  let mockSubscriptionRepo: any;
  let mockPlanRepo: any;
  let mockUserRepo: any;
  let mockStripeService: any;
  let mockAuditLogsService: any;
  let mockDataSource: any;
  let mockQueryRunner: any;
  let mockSubscriptionsService: any;

  beforeEach(() => {
    mockPaymentRepo = {
      findOne: vi.fn(),
      find: vi.fn().mockResolvedValue([]),
      save: vi.fn((entity) => Promise.resolve({ id: 'payment-1', ...entity })),
      createQueryBuilder: vi.fn(() => ({
        leftJoinAndSelect: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        take: vi.fn().mockReturnThis(),
        getManyAndCount: vi.fn().mockResolvedValue([[], 0]),
      })),
    };

    mockStripeEventRepo = {
      findOne: vi.fn(),
      create: vi.fn((e) => e),
      save: vi.fn((e) => Promise.resolve(e)),
    };

    mockSubscriptionRepo = {
      findOne: vi.fn(),
      find: vi.fn(),
      create: vi.fn((s) => s),
      save: vi.fn((s) => Promise.resolve({ id: 'sub-1', ...s })),
    };

    mockPlanRepo = {
      findOne: vi.fn(),
    };

    mockUserRepo = {
      findOne: vi.fn(),
      create: vi.fn((u) => u),
      save: vi.fn((u) => Promise.resolve({ id: 'user-1', ...u })),
    };

    mockStripeService = {
      isDemoMode: true,
      createCheckoutSession: vi.fn().mockResolvedValue({
        sessionId: 'cs_test_123',
        url: 'https://checkout.stripe.test/cs_test_123',
      }),
      constructWebhookEvent: vi.fn(),
      processRefund: vi.fn().mockResolvedValue({
        refundId: 're_123',
        amount: 4.99,
        status: 'succeeded',
      }),
      findPaymentIntent: vi.fn().mockResolvedValue(null),
      cancelSubscription: vi.fn(),
    };

    mockSubscriptionsService = { cancelAdmin: vi.fn().mockResolvedValue({}) };

    mockAuditLogsService = {
      log: vi.fn().mockResolvedValue({ id: 'audit-1' }),
    };

    mockQueryRunner = {
      connect: vi.fn().mockResolvedValue(undefined),
      startTransaction: vi.fn().mockResolvedValue(undefined),
      commitTransaction: vi.fn().mockResolvedValue(undefined),
      rollbackTransaction: vi.fn().mockResolvedValue(undefined),
      release: vi.fn().mockResolvedValue(undefined),
      manager: {
        findOne: vi.fn(),
        create: vi.fn((_entity, data) => data),
        save: vi.fn((entity) => Promise.resolve({ id: 'saved-id', ...entity })),
      },
    };

    mockDataSource = {
      createQueryRunner: vi.fn(() => mockQueryRunner),
      transaction: vi.fn((work) =>
        work({
          findOne: (_entity: unknown, options: unknown) => mockPaymentRepo.findOne(options),
          save: mockPaymentRepo.save,
        }),
      ),
    };

    service = new PaymentsService(
      mockPaymentRepo,
      mockStripeEventRepo,
      mockSubscriptionRepo,
      mockPlanRepo,
      mockUserRepo,
      mockStripeService,
      mockAuditLogsService,
      mockDataSource,
      mockSubscriptionsService,
    );
  });

  afterEach(() => vi.unstubAllEnvs());

  describe('createCheckoutSession', () => {
    it('sends the student back to the website in FRONTEND_URL by default', async () => {
      vi.stubEnv('FRONTEND_URL', 'https://internly.test/, http://localhost:3001');
      mockUserRepo.findOne.mockResolvedValue({
        id: 'u1',
        email: 's@internly.test',
        emailVerified: true,
      });
      mockPlanRepo.findOne.mockResolvedValue({ id: 'plan-1', name: 'Premium', price: 4.99, currency: 'USD' });

      await service.createCheckoutSession('u1', { planId: 'plan-1' });

      expect(mockStripeService.createCheckoutSession).toHaveBeenCalledWith(
        expect.objectContaining({
          successUrl: 'https://internly.test/payment/success',
          cancelUrl: 'https://internly.test/payment/cancel',
        }),
      );
    });

    it('refuses checkout when the student already has a running subscription', async () => {
      mockUserRepo.findOne.mockResolvedValue({
        id: 'u1',
        email: 's@internly.test',
        emailVerified: true,
      });
      mockPlanRepo.findOne.mockResolvedValue({ id: 'plan-1', name: 'Premium', price: 4.99, currency: 'USD' });
      mockSubscriptionRepo.findOne.mockResolvedValue({
        id: 'sub-1',
        userId: 'u1',
        status: SubscriptionStatus.ACTIVE,
        currentPeriodEnd: new Date(Date.now() + 86_400_000),
      });

      await expect(service.createCheckoutSession('u1', { planId: 'plan-1' })).rejects.toThrow(
        ConflictException,
      );
      expect(mockStripeService.createCheckoutSession).not.toHaveBeenCalled();
    });

    it('allows checkout when an older subscription has ended or expired', async () => {
      mockUserRepo.findOne.mockResolvedValue({
        id: 'u1',
        email: 's@internly.test',
        emailVerified: true,
      });
      mockPlanRepo.findOne.mockResolvedValue({ id: 'plan-1', name: 'Premium', price: 4.99, currency: 'USD' });
      mockSubscriptionRepo.findOne.mockResolvedValue({
        id: 'sub-1',
        userId: 'u1',
        status: SubscriptionStatus.ACTIVE,
        currentPeriodEnd: new Date(Date.now() - 86_400_000),
      });

      await service.createCheckoutSession('u1', { planId: 'plan-1' });
      expect(mockStripeService.createCheckoutSession).toHaveBeenCalled();
    });
  });

  describe('processDemoPayment (1-Click Demo Pay)', () => {
    it('should execute multi-table transaction and activate subscription with $4.99 payment', async () => {
      mockUserRepo.findOne.mockResolvedValue({
        id: 'student-123',
        email: 'student@internly.edu',
        emailVerified: true,
      });

      mockPlanRepo.findOne.mockResolvedValue({
        id: 'plan-499',
        name: 'Premium Student Plan',
        price: 4.99,
        currency: 'USD',
      });

      mockQueryRunner.manager.findOne.mockResolvedValue(null); // No previous subscription

      const result = await service.processDemoPayment('student-123', {});

      expect(result.success).toBe(true);
      expect(mockQueryRunner.startTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.manager.save).toHaveBeenCalledTimes(3); // sub, payment, stripeEvent
      expect(mockAuditLogsService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'DEMO_SUBSCRIPTION_ACTIVATED',
          actorId: 'student-123',
        }),
      );
      expect(mockQueryRunner.commitTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();
    });
  });

  describe('processDemoPayment with real Stripe configured', () => {
    it('refuses to grant free Premium', async () => {
      mockStripeService.isDemoMode = false;
      await expect(service.processDemoPayment('student-123', {})).rejects.toThrow(
        ForbiddenException,
      );
      expect(mockDataSource.createQueryRunner).not.toHaveBeenCalled();
    });
  });

  describe('invoice.payment_succeeded', () => {
    it('skips the first invoice (already recorded by checkout.session.completed)', async () => {
      mockStripeService.constructWebhookEvent.mockReturnValue({
        id: 'evt_inv_first',
        type: 'invoice.payment_succeeded',
        data: { object: { id: 'in_1', billing_reason: 'subscription_create', subscription: 'sub_x' } },
      });
      mockStripeEventRepo.findOne.mockResolvedValue(null);

      await service.handleWebhook('raw', 'sig');

      expect(mockQueryRunner.manager.findOne).not.toHaveBeenCalled();
    });

    it('reads the subscription id from invoice.parent (newer Stripe API) on renewal', async () => {
      mockStripeService.constructWebhookEvent.mockReturnValue({
        id: 'evt_inv_renew',
        type: 'invoice.payment_succeeded',
        data: {
          object: {
            id: 'in_2',
            billing_reason: 'subscription_cycle',
            amount_paid: 499,
            currency: 'usd',
            parent: { subscription_details: { subscription: 'sub_parent_1' } },
          },
        },
      });
      mockStripeEventRepo.findOne.mockResolvedValue(null);
      mockQueryRunner.manager.findOne.mockResolvedValue({ id: 'sub-1', userId: 'student-1' });

      await service.handleWebhook('raw', 'sig');

      expect(mockQueryRunner.manager.findOne).toHaveBeenCalledWith(expect.anything(), {
        where: { stripeSubscriptionId: 'sub_parent_1' },
      });
      expect(mockQueryRunner.manager.save).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 4.99, status: PaymentStatus.SUCCEEDED }),
      );
    });
  });

  describe('handleWebhook (Idempotency and Signature Processing)', () => {
    it('should be idempotent and skip already processed events', async () => {
      mockStripeService.constructWebhookEvent.mockReturnValue({
        id: 'evt_duplicate_123',
        type: 'checkout.session.completed',
      });

      mockStripeEventRepo.findOne.mockResolvedValue({
        id: 'evt_duplicate_123',
        status: 'PROCESSED',
      });

      const result = await service.handleWebhook('raw_payload', 'sig_123');

      expect(result.received).toBe(true);
      expect(result.message).toBe('Event already processed');
      expect(mockQueryRunner.startTransaction).not.toHaveBeenCalled();
    });

    it('should process new checkout.session.completed inside a transaction', async () => {
      mockStripeService.constructWebhookEvent.mockReturnValue({
        id: 'evt_new_456',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_test_session',
            subscription: 'sub_stripe_1',
            customer: 'cus_stripe_1',
            metadata: {
              userId: 'student-123',
              planId: 'plan-499',
            },
          },
        },
      });

      mockStripeEventRepo.findOne.mockResolvedValue(null);
      mockQueryRunner.manager.findOne
        .mockResolvedValueOnce({ id: 'plan-499', price: 4.99, currency: 'USD' }) // Plan
        .mockResolvedValueOnce({ id: 'student-123' }) // Lock
        .mockResolvedValueOnce(null); // Existing sub

      const result = await service.handleWebhook('raw_payload', 'sig_123');

      expect(result.received).toBe(true);
      expect(mockQueryRunner.startTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.commitTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();
    });

    it('keeps the invoice of the first payment, and clears the end date of an old subscription', async () => {
      mockStripeService.constructWebhookEvent.mockReturnValue({
        id: 'evt_first',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_1',
            subscription: 'sub_2',
            customer: 'cus_1',
            // Stripe sends null here in subscription mode.
            payment_intent: null,
            invoice: 'in_first',
            metadata: { userId: 'u1', planId: 'plan-1' },
          },
        },
      });
      mockStripeEventRepo.findOne.mockResolvedValue(null);
      mockQueryRunner.manager.findOne
        .mockResolvedValueOnce({ id: 'plan-1', price: 4.99, currency: 'USD' })
        .mockResolvedValueOnce({ id: 'u1' })
        .mockResolvedValueOnce({ id: 'sub-1', status: 'CANCELED', endedAt: new Date() });

      await service.handleWebhook('raw', 'sig');

      expect(mockQueryRunner.manager.save).toHaveBeenCalledWith(
        expect.objectContaining({ stripeCheckoutSessionId: 'cs_1', stripeInvoiceId: 'in_first' }),
      );
      expect(mockQueryRunner.manager.save).toHaveBeenCalledWith(
        expect.objectContaining({ stripeSubscriptionId: 'sub_2', endedAt: null }),
      );
    });
  });

  describe('checkout.session.completed next to another subscription', () => {
    const DAY = 86_400_000;
    const complete = async (existing: object) => {
      mockStripeService.constructWebhookEvent.mockReturnValue({
        id: 'evt_2',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_2',
            subscription: 'sub_new',
            metadata: { userId: 'u1', planId: 'plan-1' },
          },
        },
      });
      mockStripeEventRepo.findOne.mockResolvedValue(null);
      mockQueryRunner.manager.findOne
        .mockResolvedValueOnce({ id: 'plan-1', price: 4.99, currency: 'USD' })
        .mockResolvedValueOnce({ id: 'u1' })
        .mockResolvedValueOnce({ id: 'sub-1', ...existing });
      await service.handleWebhook('raw', 'sig');
      return mockQueryRunner.manager.save.mock.calls[0][0];
    };
    const inDays = (days: number) => new Date(Date.now() + days * DAY);

    it('adds the month and stops the second from charging when a student paid twice', async () => {
      const saved = await complete({
        status: SubscriptionStatus.ACTIVE,
        stripeSubscriptionId: 'sub_old',
        currentPeriodEnd: inDays(20),
      });
      expect(mockStripeService.cancelSubscription).toHaveBeenCalledExactlyOnceWith('sub_new', false);
      expect(saved.stripeSubscriptionId).toBe('sub_old');
      expect(saved.currentPeriodEnd.getTime()).toBeGreaterThan(inDays(47).getTime());
    });

    it('replaces one that was ending, without losing the days left', async () => {
      const saved = await complete({
        status: SubscriptionStatus.ACTIVE,
        stripeSubscriptionId: 'sub_old',
        cancelAtPeriodEnd: true,
        currentPeriodEnd: inDays(20),
      });
      expect(mockStripeService.cancelSubscription).toHaveBeenCalledExactlyOnceWith('sub_old', false);
      expect(saved).toMatchObject({ stripeSubscriptionId: 'sub_new', cancelAtPeriodEnd: false });
      expect(saved.currentPeriodEnd.getTime()).toBeGreaterThan(inDays(47).getTime());
    });

    it('ends the one whose payment failed', async () => {
      const saved = await complete({
        status: SubscriptionStatus.PAST_DUE,
        stripeSubscriptionId: 'sub_old',
        currentPeriodEnd: inDays(-1),
      });
      expect(mockStripeService.cancelSubscription).toHaveBeenCalledExactlyOnceWith('sub_old', false);
      expect(saved).toMatchObject({ status: 'ACTIVE', stripeSubscriptionId: 'sub_new' });
    });

    it('does nothing when the same checkout is reported twice', async () => {
      mockQueryRunner.manager.save.mockClear();
      const first = await complete({
        status: SubscriptionStatus.ACTIVE,
        stripeSubscriptionId: 'sub_new',
        currentPeriodEnd: inDays(20),
      });
      // Only the event itself was saved.
      expect(first).toMatchObject({ status: 'PROCESSED' });
      expect(mockStripeService.cancelSubscription).not.toHaveBeenCalled();
      expect(mockAuditLogsService.log).not.toHaveBeenCalled();
    });
  });

  describe('refundPayment (Admin Refund with Transaction)', () => {
    it('should process refund, update payment status to REFUNDED, and record audit log', async () => {
      mockPaymentRepo.findOne.mockResolvedValue({
        id: 'pay-123',
        amount: 4.99,
        refundedAmount: 0,
        status: PaymentStatus.SUCCEEDED,
        stripePaymentIntentId: 'pi_test_123',
      });

      const result = await service.refundPayment(
        'pay-123',
        { amount: 4.99, reason: 'Course demo refund' },
        'admin-1',
        'admin@internly.edu',
      );

      expect(mockStripeService.processRefund).toHaveBeenCalledWith({
        paymentIntentId: 'pi_test_123',
        amount: 4.99,
        reason: 'Course demo refund',
      });
      expect(result.status).toBe(PaymentStatus.REFUNDED);
      expect(mockAuditLogsService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PAYMENT_REFUNDED',
          actorRole: 'ADMIN',
        }),
      );
    });

    it('limits partial refunds to what is left and marks the last one REFUNDED', async () => {
      mockPaymentRepo.findOne.mockResolvedValue({
        id: 'pay-123',
        amount: 4.99,
        refundedAmount: 3,
        status: PaymentStatus.PARTIALLY_REFUNDED,
        stripePaymentIntentId: 'pi_test_123',
      });

      await expect(
        service.refundPayment('pay-123', { amount: 3 }, 'admin-1'),
      ).rejects.toThrow(BadRequestException);

      const result = await service.refundPayment('pay-123', {}, 'admin-1');
      expect(result.refundedAmount).toBe(4.99);
      expect(mockAuditLogsService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          oldValues: { status: PaymentStatus.PARTIALLY_REFUNDED, refundedAmount: 3 },
          newValues: expect.objectContaining({ refundedAmount: 4.99 }),
        }),
      );
      expect(result.status).toBe(PaymentStatus.REFUNDED);
    });

    it('rejects refunding a failed payment', async () => {
      mockPaymentRepo.findOne.mockResolvedValue({
        id: 'pay-9',
        amount: 4.99,
        refundedAmount: 0,
        status: PaymentStatus.FAILED,
      });

      await expect(service.refundPayment('pay-9', {}, 'admin-1')).rejects.toThrow(
        BadRequestException,
      );
      expect(mockStripeService.processRefund).not.toHaveBeenCalled();
    });

    it('should reject refund if payment is already refunded', async () => {
      mockPaymentRepo.findOne.mockResolvedValue({
        id: 'pay-123',
        amount: 4.99,
        status: PaymentStatus.REFUNDED,
      });

      await expect(
        service.refundPayment('pay-123', {}, 'admin-1'),
      ).rejects.toThrow(BadRequestException);
    });

    const firstPayment = (values: object = {}) => ({
      id: 'pay-1',
      amount: 4.99,
      refundedAmount: 0,
      status: PaymentStatus.SUCCEEDED,
      stripePaymentIntentId: null,
      stripeInvoiceId: null,
      stripeCheckoutSessionId: 'cs_1',
      subscriptionId: 'sub-1',
      subscription: { id: 'sub-1', status: 'ACTIVE' },
      createdAt: new Date('2027-01-01'),
      ...values,
    });

    it('looks up the Stripe payment when only the checkout session is known', async () => {
      mockStripeService.isDemoMode = false;
      mockPaymentRepo.findOne.mockResolvedValue(firstPayment());
      mockStripeService.findPaymentIntent.mockResolvedValue('pi_found');

      const result = await service.refundPayment('pay-1', {}, 'admin-1');

      expect(mockStripeService.findPaymentIntent).toHaveBeenCalledWith({
        invoiceId: null,
        checkoutSessionId: 'cs_1',
      });
      expect(mockStripeService.processRefund).toHaveBeenCalledWith(
        expect.objectContaining({ paymentIntentId: 'pi_found', amount: 4.99 }),
      );
      expect(result.stripePaymentIntentId).toBe('pi_found');
    });

    it('does not mark a payment as refunded when Stripe has no payment for it', async () => {
      mockStripeService.isDemoMode = false;
      mockPaymentRepo.findOne.mockResolvedValue(firstPayment());

      await expect(service.refundPayment('pay-1', {}, 'admin-1')).rejects.toThrow(
        BadRequestException,
      );
      expect(mockPaymentRepo.save).not.toHaveBeenCalled();
    });

    it('ends Premium on a full refund, after the refund is saved', async () => {
      mockPaymentRepo.findOne.mockResolvedValue(firstPayment());

      await service.refundPayment('pay-1', {}, 'admin-1', 'admin@internly.test');

      expect(mockSubscriptionsService.cancelAdmin).toHaveBeenCalledWith(
        'sub-1',
        'admin-1',
        'admin@internly.test',
      );
      expect(mockPaymentRepo.save.mock.invocationCallOrder[0]).toBeLessThan(
        mockSubscriptionsService.cancelAdmin.mock.invocationCallOrder[0],
      );
    });

    it('keeps Premium on a partial refund', async () => {
      mockPaymentRepo.findOne.mockResolvedValue(firstPayment());
      await service.refundPayment('pay-1', { amount: 1 }, 'admin-1');
      expect(mockSubscriptionsService.cancelAdmin).not.toHaveBeenCalled();
    });

    it('keeps Premium when a later payment covers the current period', async () => {
      mockPaymentRepo.findOne.mockResolvedValue(firstPayment());
      mockPaymentRepo.find.mockResolvedValue([
        firstPayment({ id: 'pay-2', createdAt: new Date('2027-02-01') }),
      ]);
      await service.refundPayment('pay-1', {}, 'admin-1');
      expect(mockSubscriptionsService.cancelAdmin).not.toHaveBeenCalled();
    });

    it('leaves a subscription that already ended alone', async () => {
      mockPaymentRepo.findOne.mockResolvedValue(
        firstPayment({ subscription: { id: 'sub-1', status: 'CANCELED' } }),
      );
      await service.refundPayment('pay-1', {}, 'admin-1');
      expect(mockSubscriptionsService.cancelAdmin).not.toHaveBeenCalled();
    });

    it('says that the money went back when only the cancellation fails', async () => {
      mockPaymentRepo.findOne.mockResolvedValue(firstPayment());
      mockSubscriptionsService.cancelAdmin.mockRejectedValue(new Error('Stripe is down'));

      await expect(service.refundPayment('pay-1', {}, 'admin-1')).rejects.toThrow(
        /refunded.*Subscriptions/,
      );
      expect(mockPaymentRepo.save).toHaveBeenCalled();
    });
  });
});
