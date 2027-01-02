import { startApp } from './support/app.js';
import type { TestApp } from './support/app.js';

describe('Application (e2e)', () => {
  let app: TestApp;
  beforeAll(async () => {
    app = await startApp();
  });
  afterAll(() => app.close());

  it('answers in the shared envelope', async () => {
    const res = await app.call('get', '/');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      message: 'Request successful',
      data: 'Hello World!',
      meta: null,
    });
  });

  it('reports errors in the shared shape', async () => {
    const missing = '/public/internships/00000000-0000-4000-8000-000000000000';
    expect((await app.call('get', missing)).body).toMatchObject({
      success: false,
      statusCode: 404,
      error: 'Not Found',
      message: 'Internship not found',
      path: `/api/v1${missing}`,
    });
    // Unknown fields and bad values are refused with one message each.
    const res = await app.call('post', '/auth/register/student', {
      body: { fullName: 'A', email: 'nope', password: 'weak', role: 'ADMIN' },
    });
    expect(res.status).toBe(400);
    expect(res.message).toEqual(
      expect.arrayContaining([
        expect.stringContaining('role should not exist'),
        expect.stringContaining('email'),
      ]),
    );
  });

  it('sends security headers and does not name its framework', async () => {
    const { headers } = await app.call('get', '/');
    expect(headers).toMatchObject({
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'SAMEORIGIN',
      'content-security-policy': expect.stringContaining("default-src 'self'"),
    });
    expect(headers).not.toHaveProperty('x-powered-by');
  });

  it('answers 400, not 500, to a malformed id', async () => {
    expect((await app.call('get', '/public/internships/not-a-uuid')).status).toBe(400);
  });
});
