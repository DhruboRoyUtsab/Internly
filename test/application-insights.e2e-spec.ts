import { randomUUID } from 'node:crypto';
import { startApp } from './support/app.js';
import type { Account, TestApp } from './support/app.js';

describe('Reply times and application progress (e2e)', () => {
  let app: TestApp;
  let recruiter: Account;
  let student: Account;
  let first: string;
  let second: string;

  const post = async (account: Account, title: string) => {
    const { data } = await app.call('post', '/internships', {
      token: account.accessToken,
      body: {
        title,
        companyName: 'Novatech',
        description: 'Build and test REST APIs with NestJS and PostgreSQL.',
        workMode: 'REMOTE',
        deadline: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      },
    });
    return data.id as string;
  };

  /** An application sent `sent` days ago, with each status just under that many days later. */
  const add = async (
    internshipId: string,
    sent: number,
    steps: [status: string, days: number][] = [],
    profileId: string = randomUUID(),
  ) => {
    const [{ id }] = await app.dataSource.query(
      `INSERT INTO applications (student_profile_id, internship_id, cover_letter_text, status, applied_at)
       VALUES ($1, $2, 'Letter', $3, now() - make_interval(days => $4)) RETURNING id`,
      [profileId, internshipId, steps.at(-1)?.[0] ?? 'APPLIED', sent],
    );
    for (const [status, days] of [['APPLIED', 0] as const, ...steps]) {
      await app.dataSource.query(
        `INSERT INTO application_status_history (application_id, to_status, created_at)
         VALUES ($1, $2, now() - make_interval(days => $3, hours => 1))`,
        [id, status, sent - days],
      );
    }
  };
  const stats = (id: string) =>
    app.call('get', `/internships/${id}/reply-stats`, {
      token: student.accessToken,
    });

  beforeAll(async () => {
    app = await startApp();
    recruiter = await app.createAccount('recruiter');
    student = await app.createAccount('student');
    first = await post(recruiter, 'Backend Intern');
    second = await post(recruiter, 'Data Intern');
  });

  afterAll(() => app.close());

  it('says nothing about a recruiter with too few applications', async () => {
    await add(first, 10, [['UNDER_REVIEW', 2]]);
    expect((await stats(first)).data).toEqual({
      enoughData: false,
      applications: 1,
      replied: 1,
      medianDays: 2,
    });
  });

  it('counts all internships of the recruiter, by the first reply', async () => {
    await add(second, 20, [
      ['UNDER_REVIEW', 3],
      ['REJECTED', 15],
    ]);
    await add(second, 30, [['REJECTED', 6]]);
    await add(second, 40);
    await add(first, 9);
    // Too new to expect a reply, and too old to matter.
    await add(first, 2, [['UNDER_REVIEW', 1]]);
    await add(first, 3);
    await add(second, 200, [['UNDER_REVIEW', 90]]);

    const expected = {
      enoughData: true,
      applications: 5,
      replied: 3,
      medianDays: 3,
    };
    expect((await stats(first)).data).toEqual(expected);
    expect((await stats(second)).data).toEqual(expected);
  });

  it('does not mix recruiters who typed the same company name', async () => {
    const other = await post(
      await app.createAccount('recruiter'),
      'Backend Intern',
    );
    expect((await stats(other)).data).toMatchObject({
      applications: 0,
      medianDays: null,
    });
  });

  it('needs a login and an internship that exists', async () => {
    expect(
      (await app.call('get', `/internships/${first}/reply-stats`)).status,
    ).toBe(401);
    expect((await stats(randomUUID())).status).toBe(404);
  });

  it('counts how far the applications of the student got', async () => {
    const progress = (account: Account) =>
      app.call('get', '/applications/me/progress', {
        token: account.accessToken,
      });
    expect((await progress(student)).data).toEqual({
      applied: 0,
      reviewed: 0,
      shortlisted: 0,
      offered: 0,
      rejectionReasons: [],
    });

    const [{ id }] = await app.dataSource.query(
      'SELECT id FROM student_profiles WHERE user_id = $1',
      [student.id],
    );
    const review = ['UNDER_REVIEW', 1] as [string, number];
    const shortlist = ['SHORTLISTED', 2] as [string, number];
    await add(first, 5, [], id);
    await add(second, 5, [['REJECTED', 1]], id);
    await add(randomUUID(), 5, [review, shortlist, ['REJECTED', 3]], id);
    await add(randomUUID(), 5, [review, shortlist, ['OFFERED', 3]], id);
    expect((await progress(student)).data).toEqual({
      applied: 4,
      reviewed: 3,
      shortlisted: 2,
      offered: 1,
      // From before recruiters had to choose one.
      rejectionReasons: [],
    });
    expect((await progress(recruiter)).status).toBe(403);
  });

  it('takes a reason from the recruiter and counts it for the student', async () => {
    const [{ id }] = await app.dataSource.query(
      'SELECT id FROM student_profiles WHERE user_id = $1',
      [student.id],
    );
    const titles = ['Cloud Intern', 'Linux Intern', 'Design Intern'];
    const reasons = ['MISSING_SKILL', 'MISSING_SKILL', 'POSITION_FILLED'];
    for (const [index, title] of titles.entries()) {
      const internshipId = await post(recruiter, title);
      await add(internshipId, 1, [], id);
      const [application] = await app.dataSource.query(
        'SELECT id FROM applications WHERE internship_id = $1',
        [internshipId],
      );
      const reject = (body: object) =>
        app.call('patch', `/applications/${application.id}/status`, {
          token: recruiter.accessToken,
          body: { status: 'REJECTED', ...body },
        });
      expect((await reject({})).status).toBe(400);
      expect((await reject({ reason: 'BORED' })).status).toBe(400);
      expect((await reject({ reason: 'OTHER' })).status).toBe(400);
      expect((await reject({ reason: reasons[index] })).status).toBe(200);

      const history = await app.call('get', `/applications/${application.id}/history`, {
        token: student.accessToken,
      });
      expect(history.data.at(-1)).toMatchObject({
        toStatus: 'REJECTED',
        reason: reasons[index],
      });
    }
    const { data } = await app.call('get', '/applications/me/progress', {
      token: student.accessToken,
    });
    expect(data.rejectionReasons).toEqual([
      { reason: 'MISSING_SKILL', count: 2 },
      { reason: 'POSITION_FILLED', count: 1 },
    ]);
  });
});
