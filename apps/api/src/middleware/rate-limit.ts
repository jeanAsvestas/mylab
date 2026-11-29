import { ERROR_CODES } from '@mylab/shared';
import { rateLimit } from 'express-rate-limit';
import { errorBody } from '../http/errors';

/**
 * Per-IP throttle for login attempts. Complements the per-account lockout:
 * lockout stops guessing one account, this stops spraying many accounts.
 */
export const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, res) => {
    res
      .status(429)
      .json(errorBody(ERROR_CODES.RATE_LIMITED, 'Too many login attempts, try again later'));
  },
});
