import { StripeService } from './stripe.service.js';

function setUp() {
  const service = new StripeService({ get: () => 'sk_test_unit' } as never);
  const stripe = {
    refunds: { create: vi.fn(async () => ({ id: 're_1', amount: 499, status: 'succeeded' })) },
    invoicePayments: {
      list: vi.fn(async () => ({
        data: [{ payment: { type: 'payment_intent', payment_intent: 'pi_1' } }],
      })),
    },
    checkout: { sessions: { retrieve: vi.fn(async () => ({ invoice: 'in_1' })) } },
  };
  // No request may leave the test.
  Object.assign(service, { stripe });
  return { service, stripe };
}

describe('StripeService', () => {
  it('accepts unsigned demo webhooks, but never in production', () => {
    const demo = new StripeService({ get: () => 'sk_test_demo_mode' } as never);
    expect(demo.constructWebhookEvent('{"id":"evt_1"}', '')).toEqual({ id: 'evt_1' });

    vi.stubEnv('NODE_ENV', 'production');
    try {
      expect(() => demo.constructWebhookEvent('{"id":"evt_1"}', '')).toThrow('disabled');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('finds the payment of an invoice', async () => {
    const { service, stripe } = setUp();
    expect(await service.findPaymentIntent({ invoiceId: 'in_9' })).toBe('pi_1');
    expect(stripe.invoicePayments.list).toHaveBeenCalledWith({ invoice: 'in_9', status: 'paid' });
    expect(stripe.checkout.sessions.retrieve).not.toHaveBeenCalled();
  });

  it('finds the invoice through the checkout session when it was not saved', async () => {
    const { service, stripe } = setUp();
    expect(await service.findPaymentIntent({ checkoutSessionId: 'cs_1' })).toBe('pi_1');
    expect(stripe.invoicePayments.list).toHaveBeenCalledWith({ invoice: 'in_1', status: 'paid' });
  });

  it('returns null when there is nothing to look up or nothing was paid', async () => {
    const { service, stripe } = setUp();
    expect(await service.findPaymentIntent({})).toBeNull();
    stripe.invoicePayments.list.mockResolvedValue({ data: [] });
    expect(await service.findPaymentIntent({ invoiceId: 'in_1' })).toBeNull();
  });

  it('sends the written reason as metadata, because Stripe accepts only fixed reasons', async () => {
    const { service, stripe } = setUp();
    await service.processRefund({ paymentIntentId: 'pi_1', amount: 4.99, reason: 'Paid twice' });
    expect(stripe.refunds.create).toHaveBeenCalledWith({
      payment_intent: 'pi_1',
      amount: 499,
      reason: 'requested_by_customer',
      metadata: { reason: 'Paid twice' },
    });
  });
});
