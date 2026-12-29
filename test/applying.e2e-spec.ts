import { startApp } from './support/app.js';
import type { Account, TestApp } from './support/app.js';

const PDF = Buffer.from('%PDF-1.7 student id');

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
  const apply = (account: Account, id: string) =>
    app.call('post', `/internships/${id}/applications`, {
      token: account.accessToken,
      body: { coverLetterText: 'I would like to join your team.' },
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

  it('shows guests a preview only', async () => {
    const { data, meta } = await app.call('get', '/public/internships');
    expect(data).toHaveLength(2);
    expect(data[0]).toMatchObject({ isLocked: true, companyName: 'Novatech Ltd' });
    expect(data[0].description).toBeUndefined();
    expect(meta.access.tier).toBe('GUEST');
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

  it('takes one application from the verified student', async () => {
    const sent = await apply(student, internshipId);
    expect(sent.status).toBe(201);
    expect(sent.data.status).toBe('APPLIED');
    applicationId = sent.data.id;
    expect((await apply(student, internshipId)).status).toBe(409);
  });

  it('opens Premium internships only after payment', async () => {
    expect((await apply(student, premiumId)).status).toBe(403);
    const paid = await app.call('post', '/payments/demo-pay', {
      token: student.accessToken,
      body: {},
    });
    expect(paid.status).toBe(201);
    expect((await apply(student, premiumId)).status).toBe(201);

    const { data, meta } = await app.call('get', '/public/internships', {
      token: student.accessToken,
    });
    expect(meta.access.tier).toBe('PREMIUM');
    expect(data[0].description).toContain('NestJS');
  });

  it('shows applicants to the recruiter who posted, and no other', async () => {
    const applicants = (by: Account) =>
      app.call('get', `/internships/${internshipId}/applications`, { token: by.accessToken });
    expect(JSON.stringify((await applicants(recruiter)).data)).toContain(applicationId);
    expect((await applicants(otherRecruiter)).status).toBe(403);
    expect((await applicants(student)).status).toBe(403);
    expect((await move('UNDER_REVIEW', otherRecruiter)).status).toBe(403);
  });

  it('moves the application step by step, without skipping', async () => {
    expect((await move('OFFERED')).status).toBe(409);
    for (const status of ['UNDER_REVIEW', 'SHORTLISTED', 'OFFERED']) {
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
    // Two applications sent and three status changes.
    const unread = await app.call('get', '/notifications/unread-count', {
      token: student.accessToken,
    });
    expect(JSON.stringify(unread.data)).toContain('5');
    // Emails are sent after the response, so give them a moment.
    await vi.waitFor(() => {
      expect(app.mails.filter((mail) => mail.html.includes('OFFERED'))).toHaveLength(1);
    });
    expect(
      (await app.call('get', `/applications/${applicationId}`, { token: otherStudent.accessToken }))
        .status,
    ).toBe(403);
  });
});
