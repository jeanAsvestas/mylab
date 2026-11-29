import { ERROR_CODES } from '@mylab/shared';
import { rateLimit } from 'express-rate-limit';
import { errorBody } from '../http/errors';

function perIpLimiter(limit: number, message: string) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json(errorBody(ERROR_CODES.RATE_LIMITED, message));
    },
  });
}

/**
 * Per-IP throttle for login attempts. Complements the per-account lockout:
 * lockout stops guessing one account, this stops spraying many accounts.
 */
export const loginRateLimiter = perIpLimiter(20, 'Too many login attempts, try again later');

/** Stops a stolen session from being used to brute-force the current password. */
export const passwordChangeRateLimiter = perIpLimiter(
  10,
  'Too many password change attempts, try again later',
);
