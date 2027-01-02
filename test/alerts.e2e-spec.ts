import { startApp } from './support/app.js';
import type { Account, TestApp } from './support/app.js';

describe('Notifications, preferences and saved search alerts (e2e)', () => {
  let app: TestApp;
  let recruiter: Account;
  let otherRecruiter: Account;

  beforeAll(async () => {
    app = await startApp();
    recruiter = await app.createAccount('recruiter');
    otherRecruiter = await app.createAccount('recruiter');
  });
  afterAll(() => app.close());

  const as = (
    { accessToken: token }: Account,
    method: 'get' | 'post' | 'patch',
    path: string,
    body?: object,
  ) => app.call(method, path, { token, body });

  const post = async (values: object = {}): Promise<string> => {
    const { status, data } = await as(recruiter, 'post', '/internships', {
      title: 'React Developer Intern',
      companyName: 'Cloudline Systems',
      description: 'Build and test pages with React and TypeScript.',
      location: 'Sylhet',
      workMode: 'REMOTE',
      deadline: '2099-12-30T12:00:00.000Z',
      ...values,
    });
    expect(status).toBe(201);
    return data.id;
  };

  interface Item {
    type: string;
    title: string;
    message: string;
    relatedEntityId: string;
  }
  const inbox = async (account: Account): Promise<Item[]> =>
    (await as(account, 'get', '/notifications')).data.items;
  /** Sent mails after sign-up, by subject. */
  const mailed = ({ email }: Account, subject: string) =>
    app.mails.filter((mail) => mail.to === email && mail.subject.startsWith(subject));

  const studentWith = async (preferences?: object, search?: object): Promise<Account> => {
    const student = await app.createAccount('student');
    if (preferences) {
      expect((await as(student, 'patch', '/alert-preferences', preferences)).status).toBe(200);
    }
    if (search) {
      const saved = await as(student, 'post', '/saved-searches', {
        name: 'React in Sylhet',
        filters: { search: 'react', location: 'sylhet' },
        alertEnabled: true,
        ...search,
      });
      expect(saved.status).toBe(201);
    }
    return student;
  };

  describe('applying', () => {
    const applyAndReview = async (student: Account): Promise<string> => {
      await app.dataSource.query(
        `INSERT INTO student_verifications (user_id, status) VALUES ($1, 'APPROVED')`,
        [student.id],
      );
      const internshipId = await post({ title: 'Backend Developer Intern' });
      const sent = await as(student, 'post', `/internships/${internshipId}/applications`, {
        coverLetterText: 'I would like to join your team.',
      });
      expect(sent.status).toBe(201);
      const moved = await as(recruiter, 'patch', `/applications/${sent.data.id}/status`, {
        status: 'UNDER_REVIEW',
      });
      expect(moved.status).toBe(200);
      return sent.data.id;
    };

    it('tells the recruiter who posted, in the app only, and the student', async () => {
      const student = await studentWith();
      const applicationId = await applyAndReview(student);

      expect((await inbox(recruiter))[0]).toMatchObject({
        type: 'APPLICATION_RECEIVED',
        title: 'New applicant',
        message: expect.stringMatching(/^student \d+ applied to "Backend Developer Intern"\.$/),
        relatedEntityId: applicationId,
      });
      expect(await inbox(otherRecruiter)).toEqual([]);

      expect((await inbox(student)).map(({ type }) => type)).toEqual([
        'APPLICATION_STATUS_UPDATED',
        'APPLICATION_SUBMITTED',
      ]);
      await vi.waitFor(() => {
        expect(mailed(student, 'Application')).toHaveLength(2);
      });
      expect(mailed(recruiter, 'Application')).toEqual([]);
      expect(mailed(recruiter, 'New')).toEqual([]);
    });

    it.each([
      [{ applicationUpdates: false }, 0, 0],
      [{ emailEnabled: false }, 2, 0],
      [{ inAppEnabled: false }, 0, 2],
      [{ internshipAlerts: false }, 2, 2],
    ])('with %j sends the student %i notifications and %i emails', async (off, inApp, emails) => {
      const student = await studentWith(off);
      const before = (await inbox(recruiter)).length;
      await applyAndReview(student);

      expect(await inbox(student)).toHaveLength(inApp);
      await vi.waitFor(() => {
        expect(mailed(student, 'Application')).toHaveLength(emails);
      });
      // The student's choice does not silence the recruiter's own notification.
      expect(await inbox(recruiter)).toHaveLength(before + 1);
    });
  });

  it('keeps the preferences that a change leaves out', async () => {
    const student = await studentWith({ emailEnabled: false });
    const changed = await as(student, 'patch', '/alert-preferences', { internshipAlerts: false });
    const expected = {
      emailEnabled: false,
      inAppEnabled: true,
      applicationUpdates: true,
      internshipAlerts: false,
      marketingEmails: false,
    };
    expect(changed.data).toMatchObject(expected);
    expect((await as(student, 'get', '/alert-preferences')).data).toMatchObject(expected);
  });

  describe('saved searches', () => {
    it('take only filters the internship list knows', async () => {
      const student = await app.createAccount('student');
      const save = (filters: object) =>
        as(student, 'post', '/saved-searches', { name: 'Mine', filters });
      const good = await save({ search: 'react', workMode: 'REMOTE', sortBy: 'NEWEST' });
      expect(good.data.filters).toEqual({
        search: 'react',
        workMode: 'REMOTE',
        sortBy: 'NEWEST',
      });
      expect((await save({ keyword: 'react' })).status).toBe(400);
      expect((await save({ workMode: 'MOON' })).status).toBe(400);
      const path = `/saved-searches/${good.data.id}`;
      expect((await as(student, 'patch', path, { filters: { search: 5 } })).status).toBe(400);
      const renamed = await as(student, 'patch', path, { name: 'React' });
      expect(renamed.data).toMatchObject({ name: 'React', filters: good.data.filters });
    });

    it('alert each matching student once, the way they chose', async () => {
      const both = await studentWith(undefined, {});
      await as(both, 'post', '/saved-searches', {
        name: 'Everything remote',
        filters: { workMode: 'REMOTE' },
        alertEnabled: true,
      });
      const emailOnly = await studentWith({ inAppEnabled: false }, {});
      const appOnly = await studentWith({ emailEnabled: false }, {});
      const silent = [
        await studentWith({ internshipAlerts: false }, {}),
        await studentWith(undefined, { alertEnabled: false }),
        await studentWith(undefined, { filters: { search: 'python' } }),
      ];
      const suspended = await studentWith(undefined, {});
      await app.dataSource.query(`UPDATE users SET status = 'SUSPENDED' WHERE id = $1`, [
        suspended.id,
      ]);
      const mails = app.mails.length;

      const internshipId = await post();
      await vi.waitFor(() => {
        expect(app.mails).toHaveLength(mails + 2);
      });

      const expected = {
        type: 'INTERNSHIP_MATCH',
        title: 'New internship matches your search',
        message:
          '"React Developer Intern" at Cloudline Systems matches your saved search "React in Sylhet".',
        relatedEntityId: internshipId,
      };
      expect(await inbox(both)).toMatchObject([expected]);
      expect(await inbox(appOnly)).toMatchObject([expected]);
      expect(await inbox(emailOnly)).toEqual([]);
      for (const student of silent) expect(await inbox(student)).toEqual([]);
      const stored = await app.dataSource.query(
        'SELECT 1 FROM notifications WHERE recipient_user_id = $1',
        [suspended.id],
      );
      expect(stored).toEqual([]);

      for (const student of [both, emailOnly]) {
        const [mail, ...more] = mailed(student, 'New internship: React Developer Intern');
        expect(more).toEqual([]);
        expect(mail.html).toContain(`/internships/${internshipId}"`);
        expect(mail.html).toContain('30 December 2099');
      }
    });

    it('stay quiet about edits, closed deadlines and internships that were not saved', async () => {
      const student = await studentWith(undefined, { filters: { search: 'golang' } });
      const edited = await post({ title: 'Data Entry Intern' });
      await as(recruiter, 'patch', `/internships/${edited}`, { title: 'Golang Intern' });
      // The API refuses a past deadline, so this one is saved directly.
      await app.dataSource.getRepository('Internship').save({
        title: 'Golang Intern (old)',
        companyName: 'Cloudline Systems',
        description: 'Too late to apply.',
        deadline: new Date('2020-01-01'),
      });
      await app.dataSource
        .transaction(async (manager) => {
          await manager.save(
            manager.create('Internship', {
              title: 'Golang Intern (undone)',
              companyName: 'Cloudline Systems',
              description: 'Never saved.',
              deadline: new Date('2099-12-30'),
            }),
          );
          throw new Error('undo');
        })
        .catch(() => undefined);

      // The last one matches, so once it arrives the others had their chance.
      const announced = await post({ title: 'Golang Intern (new)' });
      await vi.waitFor(async () => {
        expect(await inbox(student)).not.toEqual([]);
      });
      expect((await inbox(student)).map((item) => item.relatedEntityId)).toEqual([announced]);
    });
  });
});
