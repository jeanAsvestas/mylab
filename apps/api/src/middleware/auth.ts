import { ERROR_CODES, type Role } from '@mylab/shared';
import type { Request, RequestHandler } from 'express';
import { clearSessionCookie, setSessionCookie } from '../auth/cookies';
import { SESSION_COOKIE_NAME, validateSession } from '../auth/sessions';
import { HttpError } from '../http/errors';

export interface RequireAuthOptions {
  /**
   * Let users who still have to change their password through. Only for the
   * endpoints they need to do so (me, change-password, logout).
   */
  allowPendingPasswordChange?: boolean;
}

export function requireAuth(options: RequireAuthOptions = {}): RequestHandler {
  return async (req, res, next) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE_NAME];
    const validated = typeof token === 'string' && token ? await validateSession(token) : null;

    if (!validated) {
      if (token) clearSessionCookie(res);
      throw new HttpError(401, ERROR_CODES.UNAUTHENTICATED, 'Authentication required');
    }

    if (validated.refreshed) {
      setSessionCookie(res, token as string, validated.session.expiresAt);
    }

    req.auth = { user: validated.user, session: validated.session };

    if (validated.user.mustChangePassword && !options.allowPendingPasswordChange) {
      throw new HttpError(
        403,
        ERROR_CODES.PASSWORD_CHANGE_REQUIRED,
        'You must change your password before continuing',
      );
    }

    next();
  };
}

/** Returns the authenticated context; for handlers mounted behind `requireAuth`. */
export function getAuth(req: Request): NonNullable<Request['auth']> {
  if (!req.auth) {
    throw new HttpError(401, ERROR_CODES.UNAUTHENTICATED, 'Authentication required');
  }
  return req.auth;
}

/** Must run after `requireAuth`. */
export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!roles.includes(getAuth(req).user.role)) {
      throw new HttpError(403, ERROR_CODES.FORBIDDEN, 'You do not have permission to do this');
    }
    next();
  };
}
