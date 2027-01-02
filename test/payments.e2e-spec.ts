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
  const invoice = async (token: string, type: string, id = `in_${events + 1}`) => {
    const { stripeSubscriptionId } = (await subscription(token)).subscription;
    const sent = await app.call('post', '/webhooks/stripe', {
      body: {
        id: `evt_test_${++events}`,
        type,
        data: {
          object: {
            id,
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

  it('ignores a late "payment failed" about an invoice that is paid', async () => {
    const { token } = await subscribe();
    await invoice(token, 'invoice.payment_succeeded', 'in_paid');
    await invoice(token, 'invoice.payment_failed', 'in_paid');
    expect((await subscription(token)).entitlement.isPremium).toBe(true);
  });

  it('keeps Premium on while Stripe is charging a renewal', async () => {
    const student = await app.createAccount('student');
    const token = student.accessToken;
    await pay(token);
    const ended = async (ago: string, stripeId: string) => {
      await app.dataSource.query(
        `UPDATE subscriptions SET current_period_end = now() - $1::interval,
          stripe_subscription_id = $2 WHERE user_id = $3`,
        [ago, stripeId, student.id],
      );
      return (await subscription(token)).entitlement.isPremium;
    };
    expect(await ended('2 days', 'sub_late')).toBe(false);
    expect(await ended('1 hour', 'sub_demo_late')).toBe(false);
    expect(await ended('1 hour', 'sub_late')).toBe(true);
    expect((await pay(token)).status).toBe(409);

    // The new month starts when the last one ended, not when the charge went through.
    const before = Date.parse((await subscription(token)).subscription.currentPeriodEnd);
    await invoice(token, 'invoice.payment_succeeded');
    const after = Date.parse((await subscription(token)).subscription.currentPeriodEnd);
    const expected = new Date(before);
    expected.setMonth(expected.getMonth() + 1);
    expect(after).toBe(expected.getTime());
  });

  it('records what Stripe charged, not the price of today', async () => {
    const { id, accessToken: token } = await app.createAccount('student');
    const [plan] = (await app.call('get', '/subscription-plans')).data;
    const sent = await app.call('post', '/webhooks/stripe', {
      body: {
        id: 'evt_old_price',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_old_price',
            subscription: 'sub_old_price',
            metadata: { userId: id, planId: plan.id },
            amount_total: 250,
            currency: 'eur',
          },
        },
      },
    });
    expect(sent.status).toBe(200);
    const [payment] = (await app.call('get', '/payments/history', { token })).data;
    expect(payment).toMatchObject({ amount: '2.50', currency: 'EUR' });
  });

  it('stops charging students whose account an admin closes', async () => {
    const { StripeService } = await import('../src/payments/stripe.service.js');
    const cancel = vi.spyOn(StripeService.prototype, 'cancelSubscription');
    type Request = ['patch' | 'delete', string, object?];
    const close: Record<string, (id: string) => Request> = {
      suspend: (id: string) => ['patch', `/admin/users/${id}/suspend`],
      role: (id: string) => ['patch', `/admin/users/${id}/role`, { role: 'RECRUITER' }],
      hide: (id: string) => ['delete', `/users/soft/${id}`],
      erase: (id: string) => ['delete', `/users/${id}`],
    };
    for (const [how, request] of Object.entries(close)) {
      const { id, accessToken } = await app.createAccount('student');
      await pay(accessToken);
      await app.dataSource.query(
        'UPDATE subscriptions SET stripe_subscription_id = $1 WHERE user_id = $2',
        [`sub_${how}`, id],
      );
      const [method, path, body] = request(id);
      const done = await app.call(method, path, { token: admin.accessToken, body });
      expect([how, done.status]).toEqual([how, 200]);
      // The paid time stays, unless the whole account is erased.
      expect(cancel).toHaveBeenLastCalledWith(`sub_${how}`, how !== 'erase');
    }
    cancel.mockRestore();
  });

  it('refuses plans the table or the website cannot hold', async () => {
    const token = admin.accessToken;
    const [plan] = (await app.call('get', '/subscription-plans')).data;
    for (const body of [
      { name: null },
      { name: '   ' },
      { name: 'x'.repeat(101) },
      { price: null },
      { price: 1e9 },
      { currency: null },
      { currency: 'ZZZ' },
      { isActive: null },
    ]) {
      const { status } = await app.call('patch', `/subscription-plans/${plan.id}`, { token, body });
      expect([body, status]).toEqual([body, 400]);
    }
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
