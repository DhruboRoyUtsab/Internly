const MIN_LENGTH = 32;

/**
 * The secrets that sign the tokens. Whoever knows them can sign in as anyone, so in
 * production the app does not start with missing, short or shared ones. A shared secret
 * would also let a refresh token (7 days) pass as an access token (15 minutes).
 */
export function jwtSecrets(env: NodeJS.ProcessEnv): { access: string; refresh: string } {
  const access = env.JWT_ACCESS_SECRET ?? '';
  const refresh = env.JWT_REFRESH_SECRET ?? '';

  if (env.NODE_ENV === 'production') {
    if (access.length < MIN_LENGTH || refresh.length < MIN_LENGTH || access === refresh) {
      throw new Error(
        `JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be two different values of at least ${MIN_LENGTH} characters. Create each with: openssl rand -hex 32`,
      );
    }
  }
  return { access: access || 'dev-access-secret', refresh: refresh || 'dev-refresh-secret' };
}
