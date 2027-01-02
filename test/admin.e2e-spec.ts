import { startApp } from './support/app.js';
import type { Account, TestApp } from './support/app.js';

describe('Admin (e2e)', () => {
  let app: TestApp;
  let admin: Account;
  beforeAll(async () => {
    app = await startApp();
    admin = await app.createAccount('admin');
  });
  afterAll(() => app.close());

  const asAdmin = (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    body?: object,
  ) => app.call(method, path, { token: admin.accessToken, body });
  /** Actions logged about one record, oldest first. */
  const logged = async (entityId: string): Promise<string[]> => {
    const { data } = await asAdmin('get', '/admin/audit-logs?limit=100');
    return data
      .filter((log: { entityId: string }) => log.entityId === entityId)
      .map((log: { action: string }) => log.action)
      .reverse();
  };

  it('is closed to everyone else', async () => {
    const student = await app.createAccount('student');
    const recruiter = await app.createAccount('recruiter');
    const routes = [
      ['get', '/admin/users'],
      ['get', '/admin/audit-logs'],
      ['get', '/student-verification'],
      ['get', '/student-profile'],
      ['patch', `/admin/users/${student.id}/suspend`],
      ['delete', `/users/${student.id}`],
    ] as const;
    for (const [method, path] of routes) {
      expect((await app.call(method, path)).status).toBe(401);
      for (const { accessToken } of [student, recruiter]) {
        expect((await app.call(method, path, { token: accessToken })).status).toBe(403);
      }
    }
  });

  it('finds users by name, role and page', async () => {
    const { email } = await app.createAccount('recruiter');
    const found = await asAdmin('get', `/admin/users?role=RECRUITER&q=${email}&limit=1`);
    expect(found.data).toMatchObject({
      items: [{ email }],
      meta: { page: 1, limit: 1, total: 1, totalPages: 1 },
    });
    expect(JSON.stringify(found.data)).not.toMatch(/hash/i);
    expect((await asAdmin('get', '/admin/users?q=%25')).data.meta.total).toBe(0);
    expect((await asAdmin('get', '/admin/users?role=BOSS')).status).toBe(400);
  });

  it('locks a suspended user out at once, and lets them back in', async () => {
    const user = await app.createAccount('student');
    const me = () => app.call('get', '/users/me', { token: user.accessToken });

    await asAdmin('patch', `/admin/users/${user.id}/suspend`);
    expect((await me()).status).toBe(401);
    expect((await app.login(user.email)).status).toBe(403);

    await asAdmin('patch', `/admin/users/${user.id}/activate`);
    // Doing it twice changes nothing, so it is not logged twice.
    await asAdmin('patch', `/admin/users/${user.id}/activate`);
    expect((await me()).status).toBe(200);
    expect(await logged(user.id)).toEqual(['USER_SUSPENDED', 'USER_ACTIVATED']);
  });

  it('turns a student into a recruiter who can post', async () => {
    const user = await app.createAccount('student');
    await asAdmin('patch', `/admin/users/${user.id}/role`, { role: 'RECRUITER' });
    const posted = await app.call('post', '/internships', {
      token: user.accessToken,
      body: {
        title: 'QA Intern',
        companyName: 'DataForge',
        description: 'Write automated tests for our web apps.',
        workMode: 'REMOTE',
        deadline: new Date(Date.now() + 86_400_000).toISOString(),
      },
    });
    expect(posted.status).toBe(201);
    expect(await logged(user.id)).toEqual(['USER_ROLE_CHANGED']);
  });

  it('cannot suspend, demote or delete the signed-in admin', async () => {
    const refused = await Promise.all([
      asAdmin('patch', `/admin/users/${admin.id}/suspend`),
      asAdmin('patch', `/admin/users/${admin.id}/role`, { role: 'STUDENT' }),
      asAdmin('delete', `/users/${admin.id}`),
      asAdmin('delete', `/users/soft/${admin.id}`),
    ]);
    expect(refused.map((res) => res.status)).toEqual([400, 400, 400, 400]);
    expect((await asAdmin('get', '/users/me')).status).toBe(200);
    expect(await logged(admin.id)).toEqual([]);
  });

  it('hides or erases users, and logs both', async () => {
    const hidden = await app.createAccount('student');
    const erased = await app.createAccount('recruiter');
    await asAdmin('delete', `/users/soft/${hidden.id}`);
    await asAdmin('delete', `/users/${erased.id}`);
    // Already gone: nothing more to do and nothing more to log.
    expect((await asAdmin('delete', `/users/${erased.id}`)).status).toBe(404);
    expect((await asAdmin('delete', `/users/soft/${hidden.id}`)).status).toBe(404);

    // A hidden account keeps its email.
    const again = await app.call('post', '/auth/register/student', {
      body: { fullName: 'Again', email: hidden.email, password: 'Str0ngPass1' },
    });
    expect(again).toMatchObject({ status: 409, message: 'Email already Exists!' });

    for (const { accessToken, email } of [hidden, erased]) {
      expect((await app.call('get', '/users/me', { token: accessToken })).status).toBe(401);
      expect((await app.login(email)).status).toBe(401);
    }
    expect(await logged(hidden.id)).toEqual(['USER_HIDDEN']);
    expect(await logged(erased.id)).toEqual(['USER_DELETED']);
  });

  it('deletes a verification with its file, and a profile, and logs both', async () => {
    const student = await app.createAccount('student');
    const token = student.accessToken;
    const file = { name: 'id.pdf', data: Buffer.from('%PDF-1.7') };
    const request = (await app.call('post', '/student-verification', { token, file })).data;
    await asAdmin('delete', `/student-verification/${request.id}`);
    expect((await app.call('get', '/student-verification/me', { token })).status).toBe(404);
    expect((await app.call('post', '/student-verification', { token, file })).status).toBe(201);
    expect(await logged(request.id)).toEqual(['VERIFICATION_DELETED']);

    const profile = (await app.call('get', '/student-profile/me', { token })).data;
    await asAdmin('delete', `/student-profile/soft/${profile.id}`);
    expect((await app.call('get', '/student-profile/me', { token })).status).toBe(404);
    expect(await logged(profile.id)).toEqual(['STUDENT_PROFILE_HIDDEN']);
    for (const path of ['student-profile', 'student-profile/soft', 'student-verification']) {
      expect((await asAdmin('delete', `/${path}/${student.id}`)).status).toBe(404);
    }

    // The student can start over, without the old details.
    const made = await app.call('post', '/student-profile', { token, body: { department: 'CSE' } });
    expect(made.status).toBe(201);
    expect(made.data).toMatchObject({ id: profile.id, department: 'CSE', deleteAt: null });
    expect((await app.call('get', '/student-profile/me', { token })).status).toBe(200);
  });
});
