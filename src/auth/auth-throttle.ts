import { applyDecorators, SetMetadata } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ApiTooManyRequestsResponse } from '@nestjs/swagger';
import { Throttle, type ThrottlerModuleOptions } from '@nestjs/throttler';
import { ACCESS_TOKEN_SECRET, REFRESH_TOKEN_SECRET } from './auth.constants.js';
import type { JwtPayload } from './jwtStrategy.strategy.js';

const MINUTE = 60_000;
const SENSITIVE = 'throttle:sensitive';
const jwt = new JwtService({});

// Guards run before validation, so the body can hold anything.
const emailOf = (req: Record<string, any>): string => {
  const email: unknown = req.body?.email;
  return typeof email === 'string'
    ? email.trim().toLowerCase().slice(0, 320)
    : '';
};

const userIn = (token: unknown, secret: string): string | null => {
  if (typeof token !== 'string') return null;
  try {
    return jwt.verify<JwtPayload>(token, { secret }).id;
  } catch {
    return null;
  }
};

/**
 * The user a request belongs to. The website renders pages on its server, so many users
 * share its address and must be counted one by one. The token's signature is checked:
 * otherwise made-up tokens would each get a limit of their own.
 */
const userOf = (req: Record<string, any>): string | null =>
  userIn(/^Bearer (\S+)$/i.exec(req.headers?.authorization ?? '')?.[1], ACCESS_TOKEN_SECRET) ??
  userIn(req.body?.refreshToken, REFRESH_TOKEN_SECRET);

const notSensitive = (context: ExecutionContext): boolean =>
  !Reflect.getMetadata(SENSITIVE, context.getHandler());

/**
 * ThrottlerGuard runs on every route (see AppModule). Everywhere:
 * - `api`: all requests of one user, or of one address for guests, on all routes together.
 *
 * On routes marked with one of the decorators below also, per route:
 * - `ip`: all attempts from one address, high enough for a shared campus network.
 * - `account`: attempts on one email from one address, which stops password guessing.
 *   The address is part of the key so nobody can lock another person out.
 */
export const throttlerOptions: ThrottlerModuleOptions = {
  errorMessage: 'Too many attempts. Please wait a while and try again.',
  throttlers: [
    {
      name: 'api',
      limit: 300,
      ttl: MINUTE,
      generateKey: (context, address, name) => {
        const user = userOf(context.switchToHttp().getRequest());
        return `${name}|${user ? `user ${user}` : `address ${address}`}`;
      },
    },
    { name: 'ip', limit: 30, ttl: MINUTE, skipIf: notSensitive },
    {
      name: 'account',
      limit: 5,
      ttl: MINUTE,
      skipIf: notSensitive,
      getTracker: (req) => `${req.ip}|${emailOf(req)}`,
    },
  ],
};

const sensitive = applyDecorators(
  SetMetadata(SENSITIVE, true),
  ApiTooManyRequestsResponse({ description: 'Too many attempts' }),
);

/** For login and register. */
export const LimitAttempts = () => sensitive;

/**
 * For signed-in routes that ask for the password: 5 tries a minute per user, so a stolen
 * session cannot be used to guess it.
 */
export const LimitPasswordChecks = () =>
  applyDecorators(
    sensitive,
    Throttle({
      account: { limit: 5, ttl: MINUTE, getTracker: (req) => userOf(req) ?? String(req.ip) },
    }),
  );

/** For routes that send an email: 3 per address every 15 minutes, whoever asks. */
export const LimitEmails = () =>
  applyDecorators(
    sensitive,
    Throttle({ account: { limit: 3, ttl: 15 * MINUTE, getTracker: emailOf } }),
  );
