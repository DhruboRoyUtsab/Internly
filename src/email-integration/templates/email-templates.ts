import { REJECTION_REASONS } from '../../applications/constants/rejection-reason.constant.js';
import type { RejectionReason } from '../../applications/constants/rejection-reason.constant.js';
import { escapeHtml } from '../../common/utils/escape-html.js';
import { allowedOrigins } from '../../common/utils/http-config.js';
import { emailButton, emailCard, emailNote } from '../../mail/email-layout.js';

export interface ApplicationSubmittedEmailData {
  studentName: string;
  applicationId: string;
  internshipTitle: string;
  companyName: string;
}

export interface ApplicationStatusUpdatedEmailData {
  studentName: string;
  internshipTitle: string;
  companyName: string;
  newStatus: string;
  note?: string;
  /** Only for a rejection. */
  reason?: RejectionReason;
}

export interface InternshipMatchEmailData {
  studentName: string;
  internshipId: string;
  internshipTitle: string;
  companyName: string;
  searchName: string;
  deadline: Date;
}

const ACCOUNT =
  'You are receiving this email because you have an account on Internly.';

/** An address on the website. FRONTEND_URL can hold several; the first is the main one. */
const page = (path: string) => allowedOrigins(process.env.FRONTEND_URL)[0] + path;

/** 'UNDER_REVIEW' becomes 'Under review', like on the website. */
const statusName = (status: string) =>
  status.charAt(0) + status.slice(1).toLowerCase().replaceAll('_', ' ');

// Names, titles, company names and recruiter notes are user input: escape them
// so nobody can inject links or markup into emails sent to other users.
export function applicationSubmittedTemplate(
  data: ApplicationSubmittedEmailData,
): string {
  return emailCard({
    heading: `Hi ${escapeHtml(data.studentName)},`,
    body: `Your application for ${escapeHtml(data.internshipTitle)} at ${escapeHtml(data.companyName)} was submitted successfully. You can track its status in Internly.`,
    extra: emailButton(
      page(`/student/applications/${data.applicationId}`),
      'View my application',
    ),
    footer: ACCOUNT,
  });
}

export function applicationStatusUpdatedTemplate(
  data: ApplicationStatusUpdatedEmailData,
): string {
  return emailCard({
    heading: `Hi ${escapeHtml(data.studentName)},`,
    body: `The status of your application for ${escapeHtml(data.internshipTitle)} at ${escapeHtml(data.companyName)} changed to ${escapeHtml(statusName(data.newStatus))}.`,
    extra: [
      data.reason && emailNote('Reason', REJECTION_REASONS[data.reason]),
      data.note &&
        emailNote('Recruiter note', escapeHtml(data.note), 'white-space:pre-line;'),
    ]
      .filter(Boolean)
      .join(''),
    footer: ACCOUNT,
  });
}

export function internshipMatchTemplate(data: InternshipMatchEmailData): string {
  const deadline = data.deadline.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Dhaka',
  });
  return emailCard({
    heading: `Hi ${escapeHtml(data.studentName)},`,
    body: `${escapeHtml(data.internshipTitle)} at ${escapeHtml(data.companyName)} matches your saved search "${escapeHtml(data.searchName)}". You can apply until ${deadline}.`,
    extra: emailButton(page(`/internships/${data.internshipId}`), 'View internship'),
    footer:
      'You are receiving this email because alerts are on for this search. You can turn them off in Alert preferences.',
  });
}
