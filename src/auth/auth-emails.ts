import { escapeHtml } from '../common/utils/escape-html.js';
import { allowedOrigins } from '../common/utils/http-config.js';
import { tokenEmail } from '../mail/email-layout.js';

interface Email {
  subject: string;
  html: string;
}

/**
 * A link to a page of the website, without the token: links end up in browser history and
 * server logs. FRONTEND_URL can hold several addresses; the first is the main one.
 */
function pageLink(path: string, label: string): string {
  const url = allowedOrigins(process.env.FRONTEND_URL)[0] + path;
  return `<a href="${escapeHtml(url)}" style="color:#1d4ed8;font-weight:600;">${label}</a>`;
}

export function verifyAccountEmail(fullName: string, token: string): Email {
  return {
    subject: 'Verify your Internly Account',
    html: tokenEmail({
      heading: `Hi ${escapeHtml(fullName)},`,
      body: `Welcome to Internly. Copy this token and paste it on the ${pageLink('/verify-email', 'verification page')} to confirm your email.`,
      token,
      expiry: 'This token works for 7 days.',
      footer: 'Did not create an account? You can ignore this email.',
    }),
  };
}

export function resetPasswordEmail(token: string): Email {
  return {
    subject: 'Reset your password',
    html: tokenEmail({
      heading: 'Reset your password',
      body: `Copy this token and paste it on the ${pageLink('/reset-password', 'reset page')} to choose a new password.`,
      token,
      expiry: 'This token expires in 1 hour.',
      footer:
        'Did not ask for this? Ignore this email. Your password stays the same.',
    }),
  };
}
