import { escapeHtml } from '../../common/utils/escape-html.js';
import { allowedOrigins } from '../../common/utils/http-config.js';

export interface ApplicationSubmittedEmailData {
  studentName: string;
  internshipTitle: string;
  companyName: string;
}

export interface ApplicationStatusUpdatedEmailData {
  studentName: string;
  internshipTitle: string;
  companyName: string;
  newStatus: string;
  note?: string;
}

export interface InternshipMatchEmailData {
  studentName: string;
  internshipId: string;
  internshipTitle: string;
  companyName: string;
  searchName: string;
  deadline: Date;
}

function baseLayout(
  title: string,
  bodyHtml: string,
  reason = 'You are receiving this email because you have an account on Internly.',
): string {
  return `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #1f2937;">
      <h2 style="color: #2563eb; margin: 0 0 16px;">${title}</h2>
      ${bodyHtml}
      <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;" />
      <p style="font-size: 12px; color: #9ca3af;">
        ${reason}
      </p>
    </div>
  `;
}

// Names, titles, company names and recruiter notes are user input: escape them
// so nobody can inject links or markup into emails sent to other users.
export function applicationSubmittedTemplate(
  data: ApplicationSubmittedEmailData,
): string {
  return baseLayout(
    'Application Submitted',
    `
    <p>Hi ${escapeHtml(data.studentName)},</p>
    <p>Your application for <strong>${escapeHtml(data.internshipTitle)}</strong>
       at <strong>${escapeHtml(data.companyName)}</strong> was submitted successfully.</p>
    <p>You can track its status from your Internly dashboard.</p>
    `,
  );
}

export function applicationStatusUpdatedTemplate(
  data: ApplicationStatusUpdatedEmailData,
): string {
  return baseLayout(
    'Application Status Updated',
    `
    <p>Hi ${escapeHtml(data.studentName)},</p>
    <p>The status of your application for <strong>${escapeHtml(data.internshipTitle)}</strong>
       at <strong>${escapeHtml(data.companyName)}</strong> changed to
       <strong>${escapeHtml(data.newStatus)}</strong>.</p>
    ${data.note ? `<p><em>Recruiter note: ${escapeHtml(data.note)}</em></p>` : ''}
    `,
  );
}

export function internshipMatchTemplate(data: InternshipMatchEmailData): string {
  const [website] = allowedOrigins(process.env.FRONTEND_URL);
  const deadline = data.deadline.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Dhaka',
  });
  return baseLayout(
    'New Internship Matches Your Search',
    `
    <p>Hi ${escapeHtml(data.studentName)},</p>
    <p><strong>${escapeHtml(data.internshipTitle)}</strong>
       at <strong>${escapeHtml(data.companyName)}</strong> matches your saved search
       "${escapeHtml(data.searchName)}". You can apply until ${deadline}.</p>
    <p><a href="${escapeHtml(`${website}/internships/${data.internshipId}`)}">View internship</a></p>
    `,
    'You are receiving this email because alerts are on for this search. You can turn them off in Alert preferences.',
  );
}
