import { startApp } from './support/app.js';
import type { Account, TestApp } from './support/app.js';

describe('Admin dashboard (e2e)', () => {
  let app: TestApp;
  let admin: Account;
  let student: Account;
  beforeAll(async () => {
    app = await startApp();
    admin = await app.createAccount('admin');
    student = await app.createAccount('student');
  });
  afterAll(() => app.close());

  const load = async (chart: 'sign-ups' | 'revenue') =>
    (await app.call('get', `/admin/dashboard/${chart}`, { token: admin.accessToken })).data;
  /** SQL for the first moment of a month in Bangladesh: 0 is this month, 1 the one before. */
  const monthStart = (ago: number) =>
    `((date_trunc('month', now() AT TIME ZONE 'Asia/Dhaka') - interval '${ago} months') AT TIME ZONE 'Asia/Dhaka')`;

  it('is for admins only', async () => {
    for (const chart of ['sign-ups', 'revenue']) {
      const path = `/admin/dashboard/${chart}`;
      expect((await app.call('get', path)).status).toBe(401);
      expect((await app.call('get', path, { token: student.accessToken })).status).toBe(403);
    }
  });

  it('counts sign-ups by month in Bangladesh time, with empty months as zero', async () => {
    const addUser = (name: string, createdAt: string, deletedAt = 'NULL') =>
      app.dataSource.query(
        `INSERT INTO users (email, full_name, created_at, deleted_at)
         VALUES ('${name}@example.test', '${name}', ${createdAt}, ${deletedAt})`,
      );
    await addUser('first-moment', monthStart(2));
    await addUser('moment-before', `${monthStart(2)} - interval '1 second'`);
    await addUser('oldest-counted', monthStart(5));
    await addUser('too-old', `${monthStart(5)} - interval '1 second'`);
    await addUser('hidden', monthStart(2), 'now()');

    const months = await load('sign-ups');
    // Oldest first. This month: the admin and the student from above.
    expect(months.map(({ count }: { count: number }) => count)).toEqual([1, 0, 1, 1, 0, 2]);
    const [{ month }] = await app.dataSource.query(
      `SELECT to_char(now() AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM') AS month`,
    );
    expect(months.at(-1).month).toBe(month);
  });

  it('adds up payments minus refunds, without failed or open ones', async () => {
    expect(await load('revenue')).toEqual([]);
    const pay = (
      status: string,
      amount: number,
      refunded: number,
      ago: number,
      currency = 'USD',
    ) =>
      app.dataSource.query(
        `INSERT INTO payments (user_id, status, amount, refunded_amount, created_at, currency)
         VALUES ('${student.id}', '${status}', ${amount}, ${refunded}, ${monthStart(ago)}, '${currency}')`,
      );
    await pay('SUCCEEDED', 4.99, 0, 0);
    await pay('SUCCEEDED', 4.99, 0, 0);
    await pay('PARTIALLY_REFUNDED', 4.99, 2, 0);
    await pay('REFUNDED', 4.99, 4.99, 0);
    await pay('FAILED', 100, 0, 0);
    await pay('PENDING', 100, 0, 0);
    await pay('SUCCEEDED', 10, 0, 3);

    await pay('SUCCEEDED', 500, 0, 0, 'BDT');

    const series: { currency: string; months: { amount: number }[] }[] = await load('revenue');
    expect(
      series.map(({ currency, months }) => [currency, months.map(({ amount }) => amount)]),
    ).toEqual([
      ['BDT', [0, 0, 0, 0, 0, 500]],
      ['USD', [0, 0, 10, 0, 0, expect.closeTo(12.97, 5)]],
    ]);

    const overview = await app.call('get', '/admin/analytics/overview', {
      token: admin.accessToken,
    });
    expect(overview.data.revenue).toMatchObject([
      { currency: 'BDT', total: 500, refunded: 0 },
      { currency: 'USD', total: 22.97, refunded: 6.99 },
    ]);
  });
});
