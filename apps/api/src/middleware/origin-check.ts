import { ERROR_CODES } from '@mylab/shared';
import type { RequestHandler } from 'express';
import { HttpError } from '../http/errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence: state-changing requests must carry an Origin (or, failing that, Referer)
 * header that matches one of the allowed app origins. Browsers always send Origin on
 * POST/PUT/PATCH/DELETE, so a missing header means a non-browser or stripped request.
 */
export function originCheck(allowedOrigins: readonly string[]): RequestHandler {
  const allowed = new Set(allowedOrigins.map((o) => new URL(o).origin));

  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();

    const origin = req.get('origin') ?? originFromReferer(req.get('referer'));
    if (!origin || !allowed.has(origin)) {
      throw new HttpError(403, ERROR_CODES.INVALID_ORIGIN, 'Request origin not allowed');
    }
    next();
  };
}

function originFromReferer(referer: string | undefined): string | undefined {
  if (!referer) return undefined;
  try {
    return new URL(referer).origin;
  } catch {
    return undefined;
  }
}
