const FONT = `'Plus Jakarta Sans',Arial,sans-serif`;

const heading = `margin:0;font:700 24px/32px ${FONT};letter-spacing:-0.5px;color:#172554;`;
const text = `margin:8px 0 0;font:400 16px/26px ${FONT};color:#334468;`;
const small = `margin:0;font:400 14px/20px ${FONT};color:#52607f;`;

interface EmailContent {
  heading: string;
  /** HTML. Escape anything a user typed. */
  body: string;
  token: string;
  expiry: string;
  footer: string;
}

/**
 * The Internly card for emails that carry a token. Mail apps ignore most modern CSS, so
 * this uses a table and inline styles, and falls back to Arial where web fonts are blocked.
 */
export function tokenEmail({
  heading: title,
  body,
  token,
  expiry,
  footer,
}: EmailContent): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<style>@media (max-width:480px){.card{padding:24px !important}}</style>
</head>
<body style="margin:0;padding:0;background:#f7f9fe;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f9fe;">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff;border:1px solid #dfe7f5;border-radius:12px;">
<tr><td class="card" align="left" style="padding:40px;">
<p style="margin:0 0 24px;font:700 20px/28px ${FONT};letter-spacing:-0.5px;color:#172554;">Intern<span style="color:#1d4ed8;">ly</span></p>
<h1 style="${heading}">${title}</h1>
<p style="${text}">${body}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0;background:#eff6ff;border-radius:8px;">
<tr><td style="padding:20px;color:#1e3a8a;">
<p style="margin:0 0 8px;font:600 12px/16px ${FONT};">Your token</p>
<p style="margin:0;font:600 15px/24px ${FONT};word-break:break-all;">${token}</p>
</td></tr>
</table>
<p style="${small}">${expiry}</p>
<hr style="margin:24px 0;border:0;border-top:1px solid #dfe7f5;">
<p style="${small}">${footer}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}
