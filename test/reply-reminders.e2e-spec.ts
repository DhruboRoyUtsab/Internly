import type { ReplyRemindersService } from '../src/applications/reply-reminders.service.js';
import { startApp } from './support/app.js';
import type { Account, TestApp } from './support/app.js';

describe('Reply reminders for recruiters (e2e)', () => {
  let app: TestApp;
  let reminders: ReplyRemindersService;
  let recruiter: Account;
  let otherRecruiter: Account;
  let backend: string;
  let data: string;
  let other: string;

  const post = async (account: Account, title: string) => {
    const res = await app.call('post', '/internships', {
      token: account.accessToken,
      body: {
        title,
        companyName: 'Novatech',
        description: 'Build and test REST APIs with NestJS and PostgreSQL.',
        workMode: 'REMOTE',
        deadline: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      },
    });
    return res.data.id as string;
  };

  /** An application of a new student, sent this many days and one hour ago. */
  const add = async (
    internshipId: string,
    days: number,
    status = 'APPLIED',
  ) => {
    const student = await app.createAccount('student');
    await app.dataSource.query(
      `INSERT INTO applications (student_profile_id, internship_id, cover_letter_text, status, applied_at)
       SELECT id, $2, 'Letter', $3, now() - make_interval(days => $4, hours => 1)
         FROM student_profiles WHERE user_id = $1`,
      [student.id, internshipId, status, days],
    );
    return student;
  };
  const inbox = async (account: Account) => {
    const { data: list } = await app.call('get', '/notifications', {
      token: account.accessToken,
    });
    return list.items.filter(
      ({ type }: { type: string }) => type === 'APPLICATIONS_WAITING',
    );
  };
  const nextDay = () =>
    app.dataSource.query(
      `UPDATE applications SET reminded_at = reminded_at - interval '1 day'`,
    );

  beforeAll(async () => {
    app = await startApp();
    const module =
      await import('../src/applications/reply-reminders.service.js');
    reminders = app.get(module.ReplyRemindersService);
    recruiter = await app.createAccount('recruiter');
    otherRecruiter = await app.createAccount('recruiter');
    backend = await post(recruiter, 'Backend Intern');
    data = await post(recruiter, 'Data Intern');
    other = await post(otherRecruiter, 'Design Intern');
  });

  afterAll(() => app.close());

  it('leaves recruiters alone when nothing waits too long', async () => {
    await add(backend, 6);
    await add(backend, 10, 'UNDER_REVIEW');
    await add(backend, 10, 'REJECTED');
    await add(backend, 200);
    const gone = await add(backend, 10);
    await app.dataSource.query(
      'UPDATE users SET deleted_at = now() WHERE id = $1',
      [gone.id],
    );
    expect(await reminders.sendReminders()).toBe(0);
    expect(await inbox(recruiter)).toEqual([]);
  });

  it('puts everything that waits in one notification per recruiter', async () => {
    await add(backend, 8);
    await add(data, 12);
    await add(other, 7);
    expect(await reminders.sendReminders()).toBe(2);

    expect(await inbox(recruiter)).toMatchObject([
      {
        title: 'Waiting for your reply',
        message:
          '2 applications have waited at least 7 days for your reply. The oldest is for "Data Intern".',
        relatedEntityId: data,
        isRead: false,
      },
    ]);
    expect(await inbox(otherRecruiter)).toMatchObject([
      {
        message:
          '1 application for "Design Intern" has waited at least 7 days for your reply.',
        relatedEntityId: other,
      },
    ]);
  });

  it('sends one a day, and never the same application twice', async () => {
    await add(data, 9);
    // Also when two servers look at the same moment.
    expect(
      await Promise.all([reminders.sendReminders(), reminders.sendReminders()]),
    ).toEqual([0, 0]);

    await nextDay();
    const sent = await Promise.all([
      reminders.sendReminders(),
      reminders.sendReminders(),
    ]);
    expect(sent[0] + sent[1]).toBe(1);
    const [latest, ...older] = await inbox(recruiter);
    expect(latest.message).toBe(
      '1 application for "Data Intern" has waited at least 7 days for your reply.',
    );
    expect(older).toHaveLength(1);

    await nextDay();
    expect(await reminders.sendReminders()).toBe(0);
  });

  it('keeps the date of the reminder away from the student', async () => {
    const student = await add(data, 1);
    const mine = await app.call('get', '/applications/me', {
      token: student.accessToken,
    });
    expect(mine.data.items).toHaveLength(1);
    expect(mine.data.items[0]).not.toHaveProperty('remindedAt');
  });
});
