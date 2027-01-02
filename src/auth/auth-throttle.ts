import { applyDecorators, UseGuards } from '@nestjs/common';
import { ApiTooManyRequestsResponse } from '@nestjs/swagger';
import {
  Throttle,
  ThrottlerGuard,
  type ThrottlerModuleOptions,
} from '@nestjs/throttler';

const MINUTE = 60_000;

// Guards run before validation, so the body can hold anything.
const emailOf = (req: Record<string, any>): string => {
  const email: unknown = req.body?.email;
  return typeof email === 'string'
    ? email.trim().toLowerCase().slice(0, 320)
    : '';
};

/**
 * Two limits per route:
 * - `ip`: all attempts from one address, high enough for a shared campus network.
 * - `account`: attempts on one email from one address, which stops password guessing.
 *   The address is part of the key so nobody can lock another person out.
 */
export const throttlerOptions: ThrottlerModuleOptions = {
  errorMessage: 'Too many attempts. Please wait a while and try again.',
  throttlers: [
    { name: 'ip', limit: 30, ttl: MINUTE },
    {
      name: 'account',
      limit: 5,
      ttl: MINUTE,
      getTracker: (req) => `${req.ip}|${emailOf(req)}`,
    },
  ],
};

const tooMany = ApiTooManyRequestsResponse({
  description: 'Too many attempts',
});

/** For login and register. */
export const LimitAttempts = () =>
  applyDecorators(UseGuards(ThrottlerGuard), tooMany);

/**
 * For signed-in routes that ask for the password: 5 tries a minute per user, so a stolen
 * session cannot be used to guess it. Needs `UseGuards(JwtAuthGuard, ThrottlerGuard)` in
 * that order, because JwtAuthGuard finds the user.
 */
export const LimitPasswordChecks = () =>
  applyDecorators(
    Throttle({
      account: { limit: 5, ttl: MINUTE, getTracker: (req) => String(req.user.id) },
    }),
    tooMany,
  );

/** For routes that send an email: 3 per address every 15 minutes, whoever asks. */
export const LimitEmails = () =>
  applyDecorators(
    UseGuards(ThrottlerGuard),
    Throttle({ account: { limit: 3, ttl: 15 * MINUTE, getTracker: emailOf } }),
    tooMany,
  );
