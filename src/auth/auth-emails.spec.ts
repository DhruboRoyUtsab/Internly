import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetPasswordEmail, verifyAccountEmail } from './auth-emails.js';

const token = 'a1'.repeat(32);

describe('auth emails', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('links to the first website address, without the token in the link', () => {
    vi.stubEnv('FRONTEND_URL', 'https://internly.test/, http://localhost:3001');
    const verify = verifyAccountEmail('Bishal Paul', token).html;
    const reset = resetPasswordEmail(token).html;

    expect(verify).toContain('href="https://internly.test/verify-email"');
    expect(reset).toContain('href="https://internly.test/reset-password"');
    for (const html of [verify, reset]) expect(html).toContain(`>${token}</p>`);
  });

  it('escapes the name, which the user typed', () => {
    const { html } = verifyAccountEmail(
      '<a href="http://evil.test">Eve</a>',
      token,
    );
    expect(html).not.toContain('<a href="http://evil.test"');
    expect(html).toContain(
      'Hi &lt;a href=&quot;http://evil.test&quot;&gt;Eve&lt;/a&gt;,',
    );
  });
});
