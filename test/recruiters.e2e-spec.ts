import { startApp } from './support/app.js';
import type { Account, TestApp } from './support/app.js';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);

describe('Recruiter pages (e2e)', () => {
  let app: TestApp;
  let recruiter: Account;
  let other: Account;
  let admin: Account;
  let student: Account;
  let open: string;
  let closed: string;

  const get = ({ accessToken: token }: Account, path: string) => app.call('get', path, { token });
  const post = async ({ accessToken: token }: Account, title: string): Promise<string> => {
    const { status, data } = await app.call('post', '/internships', {
      token,
      body: {
        title,
        companyName: 'Novatech Ltd',
        description: 'Build and test REST APIs with a small team.',
        workMode: 'REMOTE',
        deadline: '2099-12-30T12:00:00.000Z',
      },
    });
    expect(status).toBe(201);
    return data.id;
  };

  beforeAll(async () => {
    app = await startApp();
    recruiter = await app.createAccount('recruiter');
    other = await app.createAccount('recruiter');
    admin = await app.createAccount('admin');
    student = await app.createAccount('student');

    open = await post(recruiter, 'Backend Intern');
    closed = await post(recruiter, 'Design Intern');
    await post(other, 'Data Intern');

    await app.dataSource.query(
      `INSERT INTO student_verifications (user_id, status) VALUES ($1, 'APPROVED')`,
      [student.id],
    );
    for (const id of [open, closed]) {
      const { status } = await app.call('post', `/internships/${id}/applications`, {
        token: student.accessToken,
        body: { coverLetterText: 'I would like to join your team.' },
      });
      expect(status).toBe(201);
    }
    await app.call('patch', `/internships/${closed}`, {
      token: recruiter.accessToken,
      body: { status: 'INACTIVE' },
    });
  });
  afterAll(() => app.close());

  it('lists only your own internships, with applicants and totals', async () => {
    const { status, data, meta } = await get(recruiter, '/internships/mine');
    expect(status).toBe(200);
    expect(data.map((item: { id: string }) => item.id).sort()).toEqual([open, closed].sort());
    expect(data[0]).toMatchObject({ applicantCount: 1 });
    expect(meta).toMatchObject({
      total: 2,
      summary: { all: 2, open: 1, closed: 1, applicants: 2 },
    });

    const filtered = await get(recruiter, '/internships/mine?status=INACTIVE&search=design');
    expect(filtered.data).toMatchObject([{ id: closed }]);
    expect(filtered.meta.summary.all).toBe(2);
  });

  it('lists every internship for admins only', async () => {
    expect((await get(admin, '/internships')).meta).toMatchObject({
      total: 3,
      summary: { all: 3, applicants: 2 },
    });
    expect((await get(recruiter, '/internships')).status).toBe(403);
    expect((await get(admin, '/internships/mine')).status).toBe(403);
  });

  it('opens one internship, also a closed one, only for its recruiter or an admin', async () => {
    expect((await get(recruiter, `/internships/${closed}`)).status).toBe(200);
    expect((await get(admin, `/internships/${closed}`)).status).toBe(200);
    expect((await get(other, `/internships/${closed}`)).status).toBe(403);
  });

  it('counts applications on the dashboard', async () => {
    const { status, data } = await get(recruiter, '/recruiters/dashboard');
    expect(status).toBe(200);
    expect(data).toMatchObject({ open: 1, closed: 1, applicants: 2, waiting: 2 });
    expect(data.weekly).toHaveLength(6);
    expect(data.weekly.at(-1)).toEqual({
      week: expect.stringMatching(/^\d{4}-\d\d-\d\d$/),
      count: 2,
    });
    expect(data.byStatus).toContainEqual({ status: 'APPLIED', count: 2 });

    expect((await get(other, '/recruiters/dashboard')).data.applicants).toBe(0);
    expect((await get(student, '/recruiters/dashboard')).status).toBe(403);
  });

  it('stores, shows, replaces and removes a photo', async () => {
    const path = `/recruiters/profile/${recruiter.id}/image`;
    const upload = ({ accessToken: token }: Account, data: Buffer) =>
      app.call('post', path, { token, file: { name: 'me.png', data, field: 'image' } });

    expect((await upload(other, PNG)).status).toBe(403);
    expect((await upload(recruiter, Buffer.from('<svg/>'))).status).toBe(400);
    expect((await upload(recruiter, Buffer.alloc(2 * 1024 * 1024 + 1))).status).toBe(413);

    const first = (await upload(recruiter, PNG)).data.ImageURL as string;
    const photo = await app.call('get', first);
    expect(photo.status).toBe(200);
    expect(photo.headers['content-type']).toBe('image/png');

    const second = (await upload(recruiter, PNG)).data.ImageURL as string;
    expect(second).not.toBe(first);
    expect((await app.call('get', first)).status).toBe(404);

    const removed = await app.call('delete', path, { token: recruiter.accessToken });
    expect(removed.data.ImageURL).toBeNull();
    expect((await app.call('get', second)).status).toBe(404);
  });
});
