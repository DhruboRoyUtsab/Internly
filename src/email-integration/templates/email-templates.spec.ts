import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applicationStatusUpdatedTemplate,
  applicationSubmittedTemplate,
  internshipMatchTemplate,
} from './email-templates.js';

const data = {
  studentName: 'Sam <b>Student</b>',
  internshipTitle: 'Backend Intern',
  companyName: 'A & B',
};

describe('application and alert emails', () => {
  beforeEach(() => {
    vi.stubEnv('FRONTEND_URL', 'https://internly.test, http://localhost:3001');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('links a new application to its page and escapes what users typed', () => {
    const html = applicationSubmittedTemplate({ ...data, applicationId: 'a1' });
    expect(html).toContain('href="https://internly.test/student/applications/a1"');
    expect(html).toContain('Hi Sam &lt;b&gt;Student&lt;/b&gt;,');
    expect(html).toContain('Backend Intern at A &amp; B');
  });

  it('names the status like the website and shows a note only when there is one', () => {
    const update = { ...data, newStatus: 'UNDER_REVIEW' };
    const html = applicationStatusUpdatedTemplate(update);
    expect(html).toContain('changed to Under review.');
    expect(html).not.toContain('Recruiter note');

    const withNote = applicationStatusUpdatedTemplate({ ...update, note: '<i>Hi</i>' });
    expect(withNote).toContain('Recruiter note');
    expect(withNote).toContain('&lt;i&gt;Hi&lt;/i&gt;');
  });

  it('says why an application was rejected', () => {
    const html = applicationStatusUpdatedTemplate({
      ...data,
      newStatus: 'REJECTED',
      reason: 'MISSING_SKILL',
      note: 'We need Docker.',
    });
    expect(html).toContain('changed to Rejected.');
    expect(html.indexOf('Missing a skill')).toBeGreaterThan(0);
    expect(html.indexOf('We need Docker.')).toBeGreaterThan(html.indexOf('Missing a skill'));
  });

  it('links a match to the internship, with the deadline in Dhaka time', () => {
    const html = internshipMatchTemplate({
      ...data,
      internshipId: 'i1',
      searchName: 'React "remote"',
      deadline: new Date('2026-12-29T20:00:00Z'),
    });
    expect(html).toContain('href="https://internly.test/internships/i1"');
    expect(html).toContain('React &quot;remote&quot;');
    expect(html).toContain('until 30 December 2026.');
  });
});
