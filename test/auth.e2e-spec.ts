import { JwtService } from '@nestjs/jwt';
import { startApp } from './support/app.js';
import type { Account, TestApp } from './support/app.js';

describe('Accounts and sessions (e2e)', () => {
  let app: TestApp;
  beforeAll(async () => {
    app = await startApp();
  });
  afterAll(() => app.close());

  const me = ({ accessToken }: Pick<Account, 'accessToken'>) =>
    app.call('get', '/users/me', { token: accessToken });

  it('registers, verifies the email and signs in', async () => {
    const email = 'bishal@example.test';
    const body = { fullName: 'Bishal Paul', email: 'Bishal@Example.test', password: 'Str0ngPass1' };

    const registered = await app.call('post', '/auth/register/student', { body });
    expect(registered.status).toBe(201);
    expect(registered.data).toMatchObject({ email, role: 'STUDENT' });
    expect(JSON.stringify(registered.data)).not.toMatch(/hash/i);
    expect((await app.call('post', '/auth/register/student', { body })).status).toBe(409);

    const token = app.mailedToken(email);
    expect((await app.call('post', '/auth/verify-email', { body: { token } })).data).toEqual({
      email,
    });
    // Each token works once.
    expect((await app.call('post', '/auth/verify-email', { body: { token } })).status).toBe(400);

    const { data } = await app.login(email);
    expect((await me(data)).data).toMatchObject({ email, emailVerified: true });
    // Sign-up also creates the empty profile.
    const profile = await app.call('get', '/student-profile/me', { token: data.accessToken });
    expect(profile.status).toBe(200);
  });

  it('refuses names made only of spaces, and trims the others', async () => {
    const register = (role: string, fullName: string) =>
      app.call('post', `/auth/register/${role}`, {
        body: { fullName, email: `${role}-name@example.test`, password: 'Str0ngPass1' },
      });
    for (const role of ['student', 'recruiter']) {
      expect((await register(role, '   ')).status).toBe(400);
      expect((await register(role, ' Ada ')).data.fullName).toBe('Ada');
    }
  });

  it('keeps only web addresses as portfolio links', async () => {
    const { accessToken: token } = await app.createAccount('student');
    const save = (portfolioUrl: string | null) =>
      app.call('post', '/student-profile', { token, body: { portfolioUrl } });
    for (const unsafe of ['javascript:alert(1)', 'data:text/html,x', 'ada.dev']) {
      expect((await save(unsafe)).status).toBe(400);
    }
    expect((await save('https://ada.dev/work')).status).toBe(201);
    expect((await save(null)).data.portfolioUrl).toBeNull();
  });

  it('refuses wrong passwords and missing or made-up tokens', async () => {
    const { email } = await app.createAccount('student');
    expect((await app.login(email, 'Wr0ngPass1')).status).toBe(401);
    expect((await app.call('get', '/users/me')).status).toBe(401);
    expect((await me({ accessToken: 'made.up.token' })).status).toBe(401);
  });

  it('ends one session on sign-out and leaves the other', async () => {
    const phone = await app.createAccount('student');
    const laptop = (await app.login(phone.email)).data;

    const body = { refreshToken: phone.refreshToken };
    expect((await app.call('post', '/auth/refresh', { body })).status).toBe(201);
    expect((await app.call('post', '/auth/logout', { body })).status).toBe(200);
    expect((await me(phone)).status).toBe(401);
    expect((await app.call('post', '/auth/refresh', { body })).status).toBe(401);
    expect((await me(laptop)).status).toBe(200);
  });

  const refresh = (refreshToken: string) =>
    app.call('post', '/auth/refresh', { body: { refreshToken } });

  it('ends the session when an old refresh token comes back', async () => {
    const account = await app.createAccount('student');
    const laptop = (await app.login(account.email)).data;
    const renewed = (await refresh(account.refreshToken)).data;
    await app.dataSource.query(
      `UPDATE sessions SET rotated_at = rotated_at - interval '2 minutes' WHERE user_id = $1`,
      [account.id],
    );

    expect((await refresh(account.refreshToken)).status).toBe(401);
    // Nobody can tell which of the two is the thief, so the newer token ends as well.
    expect((await refresh(renewed.refreshToken)).status).toBe(401);
    expect((await me(renewed)).status).toBe(401);
    expect((await me(laptop)).status).toBe(200);
  });

  it('accepts several requests with the same refresh token at once', async () => {
    const { refreshToken } = await app.createAccount('student');
    const answers = await Promise.all([1, 2, 3, 4].map(() => refresh(refreshToken)));
    expect(answers.map(({ status }) => status)).toEqual([201, 201, 201, 201]);
    // Whichever answer the browser keeps, it works.
    for (const { data } of answers) {
      expect((await me(data)).status).toBe(200);
      expect((await refresh(data.refreshToken)).status).toBe(201);
    }
  });

  it('keeps people signed in whose token is from before tokens worked once', async () => {
    const { id, email, refreshToken } = await app.createAccount('student');
    const jwt = new JwtService({});
    const { sid } = jwt.decode<{ sid: string }>(refreshToken);
    await app.dataSource.query('UPDATE sessions SET token_id = NULL WHERE id = $1', [sid]);
    const old = jwt.sign({ id, email, sid }, { secret: 'e2e-refresh', expiresIn: '1h' });

    const { status, data } = await refresh(old);
    expect(status).toBe(201);
    expect((await refresh(data.refreshToken)).status).toBe(201);
  });

  it('signs out the other devices when the password changes', async () => {
    const here = await app.createAccount('student');
    const elsewhere = (await app.login(here.email)).data;
    const change = (currentPassword: string) =>
      app.call('post', '/auth/change-password', {
        token: here.accessToken,
        body: { currentPassword, newPassword: 'N3wPassword' },
      });

    expect((await change('Wr0ngPass1')).status).toBe(400);
    expect((await change(here.password)).status).toBe(201);
    expect((await me(here)).status).toBe(200);
    expect((await me(elsewhere)).status).toBe(401);
    expect((await app.login(here.email)).status).toBe(401);
    expect((await app.login(here.email, 'N3wPassword')).status).toBe(201);
  });

  it('resets a forgotten password and ends every session', async () => {
    const account = await app.createAccount('student');
    const forgot = (email: string) =>
      app.call('post', '/auth/forgot-password', { body: { email } });

    const known = await forgot(account.email);
    // The answer must not reveal which emails have an account.
    expect((await forgot('nobody@example.test')).body).toEqual(known.body);

    const body = { token: app.mailedToken(account.email), password: 'N3wPassword' };
    expect((await app.call('post', '/auth/reset-password', { body })).status).toBe(201);
    expect((await app.call('post', '/auth/reset-password', { body })).status).toBe(400);
    expect((await me(account)).status).toBe(401);
    expect((await app.login(account.email, 'N3wPassword')).status).toBe(201);
  });

  it('gives the same answer for every email while the mail server is down', async () => {
    const email = 'waiting@example.test';
    await app.call('post', '/auth/register/student', {
      body: { fullName: 'Waiting', email, password: 'Str0ngPass1' },
    });
    const broken = vi.spyOn(app.mails, 'push').mockImplementation(() => {
      throw new Error('Mail server is down');
    });
    const answers = await Promise.all(
      [email, 'nobody@example.test'].map((to) =>
        app.call('post', '/auth/resend-verification', { body: { email: to } }),
      ),
    );
    expect(broken).toHaveBeenCalledOnce();
    broken.mockRestore();
    expect(answers[0].status).toBe(201);
    expect(answers[0].body).toEqual(answers[1].body);
  });

  it('does not reveal through the resend form which emails have an account', async () => {
    const verified = await app.createAccount('student');
    const resend = (email: string) =>
      app.call('post', '/auth/resend-verification', { body: { email } });
    expect((await resend(verified.email)).body).toEqual(
      (await resend('nobody@example.test')).body,
    );
  });

  it('limits password guesses with a stolen session, per user and not per address', async () => {
    const guess = async ({ accessToken }: Account) =>
      (
        await app.call('post', '/auth/change-password', {
          token: accessToken,
          body: { currentPassword: 'Wr0ngPass1', newPassword: 'N3wPassword' },
        })
      ).status;

    const victim = await app.createAccount('student');
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push(await guess(victim));
    expect(statuses).toEqual([400, 400, 400, 400, 400, 429]);
    expect(await guess(await app.createAccount('student'))).toBe(400);

    const anonymous = await app.call('post', '/auth/change-password', { body: {} });
    expect(anonymous.status).toBe(401);
  });

  it('limits all requests of a guest address, and counts signed-in users one by one', async () => {
    const { accessToken } = await app.createAccount('student');
    const from = '203.0.113.50';
    const get = async (token?: string) => (await app.call('get', '/', { from, token })).status;

    const statuses: number[] = [];
    for (let i = 0; i < 301; i++) statuses.push(await get());
    expect(statuses.slice(0, 300).every((status) => status === 200)).toBe(true);
    expect(statuses[300]).toBe(429);
    // Across routes, and a made-up token does not help.
    expect((await app.call('get', '/public/internships', { from })).status).toBe(429);
    expect(await get('made.up.token')).toBe(429);
    expect(await get(accessToken)).toBe(200);
    expect((await app.call('post', '/webhooks/stripe', { from, body: {} })).status).not.toBe(429);
  });

  it('blocks the sixth wrong password from one address, but not the owner elsewhere', async () => {
    const { email } = await app.createAccount('student');
    const attempt = () =>
      app.call('post', '/auth/login', {
        from: '203.0.113.9',
        body: { email, password: 'Wr0ngPass1' },
      });
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await attempt()).status);
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
    expect((await app.login(email)).status).toBe(201);
  });
});
