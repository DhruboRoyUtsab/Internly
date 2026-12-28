const DEFAULT_ORIGIN = 'http://localhost:3001';

/** Browser origins allowed by CORS, from a comma-separated list. */
export function allowedOrigins(value = ''): string[] {
  const origins = value
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return origins.length > 0 ? origins : [DEFAULT_ORIGIN];
}

/** Express "trust proxy" setting: a number of hops, or addresses such as "loopback". */
export function trustedProxy(value = ''): number | string {
  const setting = value.trim() || 'loopback';
  return /^\d+$/.test(setting) ? Number(setting) : setting;
}
