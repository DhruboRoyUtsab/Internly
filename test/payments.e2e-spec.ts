import { randomUUID } from 'node:crypto';
import { startApp } from './support/app.js';
import type { Account, TestApp } from './support/app.js';

describe('Refunds (e2e)', () => {
  let app: TestApp;
  let admin: Account;

  beforeAll(async () => {
    app = await startApp();
    admin = await app.createAccount('admin');
  });
  afterAll(() => app.close());

  const subscribe = async () => {
    const student = await app.createAccount('student');
    const token = student.accessToken;
    const { data } = await app.call('post', '/payments/demo-pay', { token, body: {} });
    return { token, paymentId: data.payment.id as string };
  };
  const refund = (id: string, body: object = {}) =>
    app.call('post', `/admin/payments/${id}/refund`, { token: admin.accessToken, body });
  const subscription = async (token: string) =>
    (await app.call('get', '/subscriptions/my-subscription', { token })).data;

  let events = 0;
  /** What Stripe reports about a renewal. Demo mode takes it unsigned in tests. */
  const invoice = async (token: string, type: string) => {
    const { stripeSubscriptionId } = (await subscription(token)).subscription;
    const sent = await app.call('post', '/webhooks/stripe', {
      body: {
        id: `evt_test_${++events}`,
        type,
        data: {
          object: {
            id: `in_${events}`,
            billing_reason: 'subscription_cycle',
            amount_paid: 499,
            amount_due: 499,
            currency: 'usd',
            subscription: stripeSubscriptionId,
          },
        },
      },
    });
    expect(sent.status).toBe(200);
  };
  const pay = (token: string, body: object = {}) =>
    app.call('post', '/payments/demo-pay', { token, body });

  it('refuses to charge a student who already has Premium, also twice at once', async () => {
    const { accessToken: token } = await app.createAccount('student');
    const both = await Promise.all([pay(token), pay(token)]);
    expect(both.map(({ status }) => status).sort((a, b) => a - b)).toEqual([201, 409]);
    const end = (await subscription(token)).subscription.currentPeriodEnd;
    expect((await pay(token)).status).toBe(409);
    expect((await subscription(token)).subscription.currentPeriodEnd).toBe(end);
    expect((await app.call('get', '/payments/history', { token })).data).toHaveLength(1);
  });

  it('adds a renewal to the time already paid', async () => {
    const { token } = await subscribe();
    const end = Date.parse((await subscription(token)).subscription.currentPeriodEnd);
    await invoice(token, 'invoice.payment_succeeded');
    const later = Date.parse((await subscription(token)).subscription.currentPeriodEnd);
    expect(later - end).toBeGreaterThan(27 * 86_400_000);
  });

  it('lets a student cancel after a failed renewal, and then subscribe again', async () => {
    const { token } = await subscribe();
    await invoice(token, 'invoice.payment_failed');
    expect((await subscription(token)).subscription.status).toBe('PAST_DUE');
    expect((await pay(token)).status).toBe(409);

    expect((await app.call('post', '/subscriptions/cancel', { token })).status).toBe(201);
    expect((await subscription(token)).subscription.status).toBe('CANCELED');
    expect((await pay(token)).status).toBe(201);
    expect((await subscription(token)).entitlement.isPremium).toBe(true);
  });

  it('sells only plans on sale, and only to students with a verified email', async () => {
    const { accessToken: token, id } = await app.createAccount('student');
    const recruiter = await app.createAccount('recruiter');
    const [plan] = (await app.call('get', '/subscription-plans')).data;
    expect(plan.description).not.toContain('recruiter access');

    for (const path of ['/payments/demo-pay', '/payments/checkout-session']) {
      const buy = (by: string, planId: string) =>
        app.call('post', path, { token: by, body: { planId } });
      for (const other of [recruiter, admin]) {
        expect((await buy(other.accessToken, plan.id)).status).toBe(403);
      }
      expect((await buy(token, randomUUID())).status).toBe(404);
      await app.dataSource.query('UPDATE premium_plans SET is_active = false');
      expect((await buy(token, plan.id)).status).toBe(404);
      await app.dataSource.query('UPDATE premium_plans SET is_active = true');
      await app.dataSource.query('UPDATE users SET email_verified = false WHERE id = $1', [id]);
      expect((await buy(token, plan.id)).status).toBe(400);
      await app.dataSource.query('UPDATE users SET email_verified = true WHERE id = $1', [id]);
    }
  });

  it('returns from checkout to our own website only', async () => {
    const { accessToken: token } = await app.createAccount('student');
    const [{ id: planId }] = (await app.call('get', '/subscription-plans')).data;
    const website = (process.env.FRONTEND_URL ?? 'http://localhost:3001')
      .split(',')[0]
      .trim()
      .replace(/\/+$/, '');
    const checkout = (successUrl: string) =>
      app.call('post', '/payments/checkout-session', { token, body: { planId, successUrl } });

    const ours = await checkout(`${website}/payment/success`);
    expect(ours.status).toBe(201);
    expect(ours.data.url).toContain(`${website}/payment/success?`);
    for (const url of ['https://evil.example/', `${website}@evil.example/`, 'javascript:alert(1)']) {
      expect((await checkout(url)).status).toBe(400);
    }
  });

  it('pays back once when two refunds arrive at the same moment', async () => {
    const { paymentId } = await subscribe();
    const both = await Promise.all([refund(paymentId), refund(paymentId)]);
    expect(both.map(({ status }) => status).sort((a, b) => a - b)).toEqual([201, 400]);

    const { paymentId: other } = await subscribe();
    await Promise.all([refund(other, { amount: 1 }), refund(other, { amount: 2 })]);
    const { data } = await app.call('get', `/admin/payments/${other}`, {
      token: admin.accessToken,
    });
    expect(Number(data.refundedAmount)).toBe(3);
  });

  it('ends Premium on a full refund, and the student can subscribe again', async () => {
    const { token, paymentId } = await subscribe();
    const partial = await refund(paymentId, { amount: 1 });
    expect(partial.data.status).toBe('PARTIALLY_REFUNDED');
    expect((await subscription(token)).entitlement.isPremium).toBe(true);

    const full = await refund(paymentId);
    expect(full.data.status).toBe('REFUNDED');
    expect(await subscription(token)).toMatchObject({
      entitlement: { isPremium: false },
      subscription: { status: 'CANCELED', endedAt: expect.any(String) },
    });
    expect((await app.call('get', '/recommendations', { token })).status).toBe(403);

    await app.call('post', '/payments/demo-pay', { token, body: {} });
    expect(await subscription(token)).toMatchObject({
      entitlement: { isPremium: true },
      subscription: { status: 'ACTIVE', endedAt: null },
    });
  });

  it('keeps Premium when an older payment is refunded', async () => {
    const { token, paymentId } = await subscribe();
    await invoice(token, 'invoice.payment_succeeded');
    expect((await refund(paymentId)).data.status).toBe('REFUNDED');
    expect((await subscription(token)).entitlement.isPremium).toBe(true);
  });
});
