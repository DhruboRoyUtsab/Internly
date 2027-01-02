import { randomUUID } from 'node:crypto';
import { startApp } from './support/app.js';
import type { Account, TestApp } from './support/app.js';

describe('Recommendations and insights (e2e)', () => {
  let app: TestApp;
  let recruiter: Account;

  beforeAll(async () => {
    app = await startApp();
    recruiter = await app.createAccount('recruiter');
  });
  afterAll(() => app.close());

  const post = async (values: object): Promise<string> => {
    const { status, data } = await app.call('post', '/internships', {
      token: recruiter.accessToken,
      body: {
        title: 'Backend Developer Intern',
        companyName: 'Novatech Ltd',
        description: 'Build and test REST APIs with a small team.',
        workMode: 'REMOTE',
        deadline: '2099-12-30T12:00:00.000Z',
        ...values,
      },
    });
    expect(status).toBe(201);
    return data.id;
  };
  const studentWith = async (
    profile: object,
    premium = false,
  ): Promise<Account> => {
    const student = await app.createAccount('student');
    const token = student.accessToken;
    const { data } = await app.call('get', '/student-profile/me', { token });
    const saved = await app.call('patch', `/student-profile/${data.id}`, {
      token,
      body: profile,
    });
    expect(saved.status).toBe(200);
    await app.dataSource.query(
      `INSERT INTO student_verifications (user_id, status) VALUES ($1, 'APPROVED')`,
      [student.id],
    );
    if (premium) {
      expect(
        (await app.call('post', '/payments/demo-pay', { token, body: {} }))
          .status,
      ).toBeLessThan(300);
    }
    return student;
  };
  const apply = async ({ accessToken: token }: Account, id: string) => {
    const body = { coverLetterText: 'I would like to join your team.' };
    const { status } = await app.call(
      'post',
      `/internships/${id}/applications`,
      { token, body },
    );
    expect(status).toBe(201);
  };
  const get = ({ accessToken: token }: Account, path: string) =>
    app.call('get', path, { token });

  it('recommends real, open internships the student has not applied to', async () => {
    const student = await studentWith({ skills: 'NodeJS, SQL' }, true);
    const half = await post({ skills: 'SQL, Docker' });
    const full = await post({ skills: 'Node.js, SQL' });
    const applied = await post({ skills: 'SQL' });
    await apply(student, applied);
    await post({ skills: 'Figma' });
    await post({ skills: null });
    const late = await post({ skills: 'SQL' });
    await app.dataSource.query('UPDATE internships SET deadline = $1 WHERE id = $2', [
      '2020-01-01',
      late,
    ]);
    const closed = await post({ skills: 'SQL' });
    await app.call('patch', `/internships/${closed}`, {
      token: recruiter.accessToken,
      body: { status: 'INACTIVE' },
    });

    const { status, data } = await get(student, '/recommendations');
    expect(status).toBe(200);
    expect(
      data.recommendations.map(
        (r: { internshipId: string; matchScore: number }) => [
          r.internshipId,
          r.matchScore,
        ],
      ),
    ).toEqual([
      [full, 100],
      [half, 50],
    ]);
    expect((await get(student, `/public/internships/${full}`)).status).toBe(
      200,
    );
    expect((await get(student, `/internships/${closed}/insights`)).status).toBe(
      404,
    );
  });

  it('asks a student without skills to add them', async () => {
    const student = await studentWith({ institution: 'BRAC University' }, true);
    expect((await get(student, '/recommendations')).data).toMatchObject({
      needsSkills: true,
      recommendations: [],
    });
  });

  it('counts real applicants, and shows the breakdown from five on', async () => {
    const viewer = await studentWith({}, true);
    const id = await post({ skills: 'SQL', openings: 1 });
    const insights = async () =>
      (await get(viewer, `/internships/${id}/insights`)).data;
    expect(await insights()).toMatchObject({
      totalApplicants: 0,
      hasEnoughData: false,
    });

    for (const institution of [
      'BRAC University',
      'BRAC University',
      'BRAC University',
      'AIUB',
    ]) {
      await apply(await studentWith({ institution, skills: 'SQL' }), id);
    }
    expect(await insights()).toMatchObject({
      totalApplicants: 4,
      topUniversities: [],
    });

    await apply(await studentWith({ institution: 'AIUB', skills: 'Java' }), id);
    expect(await insights()).toMatchObject({
      totalApplicants: 5,
      competitionLevel: 'MEDIUM',
      hasEnoughData: true,
      topUniversities: [
        { university: 'BRAC University', percentage: 60 },
        { university: 'AIUB', percentage: 40 },
      ],
      topSkillsInPool: [{ skill: 'SQL', percentage: 80 }],
    });
  });

  it('is for Premium students, and answers 404 for an unknown internship', async () => {
    const free = await studentWith({ skills: 'SQL' });
    const premium = await studentWith({ skills: 'SQL' }, true);
    const unknown = `/internships/${randomUUID()}/insights`;
    expect((await get(free, '/recommendations')).status).toBe(403);
    expect((await get(free, unknown)).status).toBe(403);
    expect((await get(premium, unknown)).status).toBe(404);
  });
});
