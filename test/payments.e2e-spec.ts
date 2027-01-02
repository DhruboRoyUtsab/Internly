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
    await app.call('post', '/payments/demo-pay', { token, body: {} });
    expect((await refund(paymentId)).data.status).toBe('REFUNDED');
    expect((await subscription(token)).entitlement.isPremium).toBe(true);
  });
});
