import { jwtSecrets } from './jwt-secrets.js';

const secrets = jwtSecrets(process.env);
export const ACCESS_TOKEN_SECRET = secrets.access;
export const REFRESH_TOKEN_SECRET = secrets.refresh;

export const ACCESS_TOKEN_EXPIRES =
  (process.env.JWT_ACCESS_EXPIRES as any) ?? '15m';
export const REFRESH_TOKEN_EXPIRES =
  (process.env.JWT_REFRESH_EXPIRES as any) ?? '7d';
