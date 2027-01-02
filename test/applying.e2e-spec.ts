import { startApp } from './support/app.js';
import type { Account, TestApp } from './support/app.js';

const PDF = Buffer.from('%PDF-1.7 student id');
const RESUME = Buffer.from('%PDF-1.7 resume');

/** One story from top to bottom: each step builds on the one before. */
describe('From posting an internship to an offer (e2e)', () => {
  let app: TestApp;
  let recruiter: Account;
  let otherRecruiter: Account;
  let student: Account;
  let otherStudent: Account;
  let admin: Account;
  let internshipId: string;
  let premiumId: string;
  let verificationId: string;
  let applicationId: string;
  let goneId: string;

  beforeAll(async () => {
    app = await startApp();
    recruiter = await app.createAccount('recruiter');
    otherRecruiter = await app.createAccount('recruiter');
    student = await app.createAccount('student');
    otherStudent = await app.createAccount('student');
    admin = await app.createAccount('admin');
  });
  afterAll(() => app.close());

  const post = (account: Account, values: object = {}) =>
    app.call('post', '/internships', {
      token: account.accessToken,
      body: {
        title: 'Backend Developer Intern',
        companyName: 'Novatech Ltd',
        description: 'Build and test REST APIs with NestJS and PostgreSQL. '.repeat(5),
        workMode: 'HYBRID',
        deadline: new Date(Date.now() + 86_400_000).toISOString(),
        ...values,
      },
    });
  const apply = (account: Account, id: string, resume?: Buffer) =>
    app.call('post', `/internships/${id}/applications`, {
      token: account.accessToken,
      body: { coverLetterText: 'I would like to join your team.' },
      file: resume && { name: 'my-resume.pdf', data: resume, field: 'resume' },
    });
  const upload = (account: Account, data = PDF, name = 'student-id.pdf') =>
    app.call('post', '/student-verification', {
      token: account.accessToken,
      file: { name, data },
    });
  const review = (body: object, by = admin) =>
    app.call('patch', `/student-verification/${verificationId}/review`, {
      token: by.accessToken,
      body,
    });
  const move = (status: string, by = recruiter) =>
    app.call('patch', `/applications/${applicationId}/status`, {
      token: by.accessToken,
      body: { status },
    });

  it('lets recruiters post, and nobody else', async () => {
    const created = await post(recruiter);
    expect(created.status).toBe(201);
    internshipId = created.data.id;
    premiumId = (await post(recruiter, { visibility: 'PREMIUM_EXCLUSIVE' })).data.id;

    expect((await post(student)).status).toBe(403);
    expect((await post(recruiter, { title: 'x' })).status).toBe(400);
  });

  it('refuses blank titles, past deadlines and null for required fields', async () => {
    const wrong = [
      { title: ' '.repeat(10) },
      { description: ' '.repeat(30) },
      { deadline: '2020-01-01T00:00:00.000Z' },
      { deadline: null },
      { openings: null },
      { visibility: null },
    ];
    const edit = (body: object) =>
      app.call('patch', `/internships/${internshipId}`, { token: recruiter.accessToken, body });
    for (const values of [...wrong, { title: null }, { workMode: null }]) {
      expect([values, (await post(recruiter, values)).status]).toEqual([values, 400]);
      expect([values, (await edit(values)).status]).toEqual([values, 400]);
    }
    expect((await edit({ status: null })).status).toBe(400);
    // Optional fields can be emptied.
    expect((await edit({ stipend: null, location: null })).status).toBe(200);
  });

  it('takes the internships of a suspended or hidden recruiter off the site', async () => {
    const gone = await app.createAccount('recruiter');
    const { id } = (await post(gone, { title: 'Internship of a gone recruiter' })).data;
    const asAdmin = (method: 'patch' | 'delete', path: string) =>
      app.call(method, path, { token: admin.accessToken });
    const visible = async () => {
      const list = await app.call('get', '/public/internships?search=gone recruiter');
      const detail = await app.call('get', `/public/internships/${id}`);
      return [list.meta.total, detail.status];
    };

    expect(await visible()).toEqual([1, 200]);
    await asAdmin('patch', `/admin/users/${gone.id}/suspend`);
    expect(await visible()).toEqual([0, 404]);
    await asAdmin('patch', `/admin/users/${gone.id}/activate`);
    expect(await visible()).toEqual([1, 200]);
    await asAdmin('delete', `/users/soft/${gone.id}`);
    expect(await visible()).toEqual([0, 404]);
    goneId = id;
  });

  it('takes the internships of somebody who is no longer a recruiter off the site', async () => {
    const former = await app.createAccount('recruiter');
    const { id } = (await post(former)).data;
    const turn = (role: string) =>
      app.call('patch', `/admin/users/${former.id}/role`, {
        token: admin.accessToken,
        body: { role },
      });
    const visible = async () => (await app.call('get', `/public/internships/${id}`)).status;
    await turn('STUDENT');
    expect(await visible()).toBe(404);

    // Back and forth also works when the student profile was hidden in between.
    const [profile] = await app.dataSource.query(
      'SELECT id FROM student_profiles WHERE user_id = $1',
      [former.id],
    );
    await app.call('delete', `/student-profile/soft/${profile.id}`, { token: admin.accessToken });
    expect((await turn('RECRUITER')).status).toBe(200);
    expect(await visible()).toBe(200);
    expect((await turn('STUDENT')).status).toBe(200);
    const mine = await app.call('get', '/student-profile/me', { token: former.accessToken });
    expect(mine.status).toBe(200);
  });

  it('refuses null characters and far-off pages instead of failing', async () => {
    for (const query of ['search=a%00b', 'page=1000000000000000000']) {
      expect((await app.call('get', `/public/internships?${query}`)).status).toBe(400);
    }
    expect((await post(recruiter, { title: 'Backend\u0000 Intern' })).status).toBe(400);
  });

  it('shows guests a preview only', async () => {
    const { data, meta } = await app.call('get', '/public/internships');
    expect(data).toHaveLength(2);
    expect(data[0]).toMatchObject({ isLocked: true, companyName: 'Novatech Ltd' });
    expect(data[0].description).toBeUndefined();
    expect(meta.access.tier).toBe('GUEST');
  });

  it('takes applications from students only, with a real letter', async () => {
    expect((await apply(recruiter, internshipId)).status).toBe(403);
    const blank = await app.call('post', `/internships/${internshipId}/applications`, {
      token: student.accessToken,
      body: { coverLetterText: '   ' },
    });
    expect(blank.status).toBe(400);
  });

  it('keeps unverified students from applying', async () => {
    expect((await apply(student, internshipId)).status).toBe(403);
  });

  it('takes a real document, one at a time', async () => {
    expect((await upload(student, Buffer.from('<html>'))).status).toBe(400);
    const sent = await upload(student);
    expect(sent.status).toBe(201);
    expect(sent.data).toMatchObject({
      status: 'PENDING',
      document: { fileName: 'student-id.pdf', mimeType: 'application/pdf', size: PDF.length },
    });
    verificationId = sent.data.id;
    expect((await upload(student)).status).toBe(409);
  });

  it('opens the document for its owner and admins only', async () => {
    const open = (account: Account) =>
      app.call('get', `/student-verification/${verificationId}/document`, {
        token: account.accessToken,
      });
    for (const allowed of [student, admin]) {
      const res = await open(allowed);
      expect(res.status).toBe(200);
      expect(res.headers).toMatchObject({
        'content-type': 'application/pdf',
        'x-content-type-options': 'nosniff',
      });
      expect(res.body).toEqual(PDF);
    }
    for (const refused of [otherStudent, recruiter]) {
      expect((await open(refused)).status).toBe(403);
    }
  });

  it('lets an admin reject, the student resend, and the admin approve', async () => {
    expect((await review({ status: 'APPROVED' }, student)).status).toBe(403);
    expect((await review({ status: 'REJECTED', adminNote: 'Too blurry' })).data).toMatchObject({
      status: 'REJECTED',
      adminNote: 'Too blurry',
      reviewedBy: admin.id,
    });
    expect((await apply(student, internshipId)).status).toBe(403);

    const again = await upload(student);
    expect(again.data).toMatchObject({ id: verificationId, status: 'PENDING', adminNote: null });
    expect((await review({ status: 'APPROVED' })).data.status).toBe('APPROVED');
  });

  it('refuses a resume that is no PDF or too large, and keeps nothing', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const refused = await apply(student, internshipId, png);
    expect(refused.status).toBe(400);
    expect(refused.message).toBe('The resume must be a PDF file');
    const large = Buffer.concat([RESUME, Buffer.alloc(5 * 1024 * 1024)]);
    expect((await apply(student, internshipId, large)).status).toBe(413);
    const mine = await app.call('get', '/applications/me', { token: student.accessToken });
    expect(mine.data.total).toBe(0);
  });

  it('takes one application from the verified student', async () => {
    const sent = await apply(student, internshipId, RESUME);
    expect(sent.status).toBe(201);
    expect(sent.data.status).toBe('APPLIED');
    applicationId = sent.data.id;
    expect((await apply(student, internshipId, RESUME)).status).toBe(409);
    // Verified or not, nobody can apply to a hidden recruiter.
    expect((await apply(student, goneId)).status).toBe(409);
    // The refused one left no file behind.
    expect(await app.dataSource.query('SELECT count(*)::int AS n FROM resume_files')).toEqual([
      { n: 1 },
    ]);
  });

  it('opens the resume for the student, the recruiter who posted and admins', async () => {
    const open = (account: Account, id = applicationId) =>
      app.call('get', `/applications/${id}/resume`, { token: account.accessToken });
    for (const allowed of [student, recruiter, admin]) {
      const res = await open(allowed);
      expect(res.status).toBe(200);
      expect(res.headers).toMatchObject({
        'content-type': 'application/pdf',
        'content-disposition': "inline; filename*=UTF-8''my-resume.pdf",
        'x-content-type-options': 'nosniff',
      });
      expect(res.body).toEqual(RESUME);
    }
    for (const refused of [otherStudent, otherRecruiter]) {
      expect((await open(refused)).status).toBe(403);
    }
  });

  it('opens Premium internships only after payment', async () => {
    expect((await apply(student, premiumId)).status).toBe(403);
    const paid = await app.call('post', '/payments/demo-pay', {
      token: student.accessToken,
      body: {},
    });
    expect(paid.status).toBe(201);
    // Without a resume, which is optional.
    const sent = await apply(student, premiumId);
    expect(sent.status).toBe(201);
    const resume = await app.call('get', `/applications/${sent.data.id}/resume`, {
      token: student.accessToken,
    });
    expect(resume.status).toBe(404);

    const { data, meta } = await app.call('get', '/public/internships', {
      token: student.accessToken,
    });
    expect(meta.access.tier).toBe('PREMIUM');
    expect(data[0].description).toContain('NestJS');
  });

  it('shows applicants to the recruiter who posted, and no other', async () => {
    const applicants = (by: Account) =>
      app.call('get', `/internships/${internshipId}/applications`, { token: by.accessToken });
    const { data } = await applicants(recruiter);
    expect(data).toMatchObject({
      total: 1,
      items: [
        {
          id: applicationId,
          studentProfile: { user: { id: student.id, email: student.email } },
          resumeFile: { fileName: 'my-resume.pdf', size: RESUME.length },
        },
      ],
    });
    // Only what the page shows: no account details and not the file itself.
    expect(Object.keys(data.items[0].studentProfile.user).sort()).toEqual([
      'email',
      'fullName',
      'id',
    ]);
    expect(data.items[0].resumeFile.data).toBeUndefined();
    expect((await applicants(otherRecruiter)).status).toBe(403);
    expect((await applicants(student)).status).toBe(403);
    expect((await move('UNDER_REVIEW', otherRecruiter)).status).toBe(403);
  });

  it('shows students the internship behind each application and saved item', async () => {
    const token = student.accessToken;
    const mine = await app.call('get', '/applications/me?limit=1&page=2', { token });
    expect(mine.data).toMatchObject({
      total: 2,
      totalPages: 2,
      items: [
        {
          id: applicationId,
          internship: { title: 'Backend Developer Intern', companyName: 'Novatech Ltd' },
        },
      ],
    });
    const detail = await app.call('get', `/applications/${applicationId}`, { token });
    expect(detail.data).toMatchObject({
      coverLetterText: 'I would like to join your team.',
      internship: { id: internshipId, workMode: 'HYBRID' },
      studentProfile: { user: { email: student.email } },
      resumeFile: { fileName: 'my-resume.pdf' },
    });

    // Free students see no Premium details this way.
    const free = { token: otherStudent.accessToken };
    await app.call('post', `/saved-internships/${premiumId}`, free);
    const saved = await app.call('get', '/saved-internships', free);
    expect(saved.data.items).toMatchObject([
      { internship: { id: premiumId, visibility: 'PREMIUM_EXCLUSIVE' } },
    ]);
    for (const { internship } of [...mine.data.items, detail.data, ...saved.data.items]) {
      for (const field of ['description', 'stipend', 'openings', 'skills', 'recruiter']) {
        expect(internship).not.toHaveProperty(field);
      }
    }
  });

  it('moves the application step by step, without skipping', async () => {
    expect((await move('OFFERED')).status).toBe(409);
    // At the same moment, only one of two changes goes through.
    const both = await Promise.all([move('UNDER_REVIEW'), move('UNDER_REVIEW')]);
    expect(both.map(({ status }) => status).sort((a, b) => a - b)).toEqual([200, 409]);
    for (const status of ['SHORTLISTED', 'OFFERED']) {
      expect((await move(status)).data.status).toBe(status);
    }
    expect((await move('REJECTED')).status).toBe(409);
  });

  it('keeps the student informed', async () => {
    const history = await app.call('get', `/applications/${applicationId}/history`, {
      token: student.accessToken,
    });
    expect(history.message).toBe('Request successful');
    expect(history.data.map((step: { toStatus: string }) => step.toStatus)).toEqual([
      'APPLIED',
      'UNDER_REVIEW',
      'SHORTLISTED',
      'OFFERED',
    ]);
    // A rejected and an approved document, two applications sent and three status changes.
    const unread = await app.call('get', '/notifications/unread-count', {
      token: student.accessToken,
    });
    expect(unread.data).toEqual({ unreadCount: 7 });
    // Emails are sent after the response, so give them a moment.
    await vi.waitFor(() => {
      expect(app.mails.filter((mail) => mail.html.includes('changed to Offered.'))).toHaveLength(1);
    });
    expect(
      (await app.call('get', `/applications/${applicationId}`, { token: otherStudent.accessToken }))
        .status,
    ).toBe(403);
  });

  it('keeps an application readable when its internship or student is gone', async () => {
    const token = student.accessToken;
    await app.call('delete', `/internships/${premiumId}`, { token: recruiter.accessToken });
    const { data } = await app.call('get', '/applications/me', { token });
    expect(data.total).toBe(2);
    expect(data.items[0].internship).toBeNull();

    const { id } = data.items[0];
    const news = await app.call('get', '/notifications?limit=1', { token });
    expect(news.data.items).toMatchObject([{ type: 'INTERNSHIP_REMOVED', relatedEntityId: id }]);
    const detail = await app.call('get', `/applications/${id}`, { token });
    expect(detail).toMatchObject({ status: 200, data: { id, internship: null } });
    expect((await app.call('get', `/applications/${id}/history`, { token })).status).toBe(200);

    // Erasing the student erases the resume, and the recruiter's list still works.
    await app.call('delete', `/users/${student.id}`, { token: admin.accessToken });
    expect(await app.dataSource.query('SELECT id FROM resume_files')).toEqual([]);
    const applicants = await app.call('get', `/internships/${internshipId}/applications`, {
      token: recruiter.accessToken,
    });
    expect(applicants.data.items).toMatchObject([
      { id: applicationId, studentProfile: null, resumeFile: null },
    ]);
  });
});
