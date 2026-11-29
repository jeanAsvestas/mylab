import { changePasswordRequestSchema, ERROR_CODES, loginRequestSchema } from '@mylab/shared';
import { Router } from 'express';
import { auditContextFromRequest, writeAudit } from '../audit/audit';
import { changeOwnPassword } from '../auth/account';
import { authenticate } from '../auth/authenticate';
import { clearSessionCookie, setSessionCookie } from '../auth/cookies';
import { toPublicUser } from '../auth/public-user';
import { createSession, revokeSessionByToken, SESSION_COOKIE_NAME } from '../auth/sessions';
import { db } from '../db/client';
import { HttpError } from '../http/errors';
import { getAuth, requireAuth } from '../middleware/auth';
import { loginRateLimiter, passwordChangeRateLimiter } from '../middleware/rate-limit';

export const authRouter = Router();

function sessionToken(cookies: Record<string, unknown> | undefined): string | null {
  const token = cookies?.[SESSION_COOKIE_NAME];
  return typeof token === 'string' && token ? token : null;
}

authRouter.post('/login', loginRateLimiter, async (req, res) => {
  const { username, password } = loginRequestSchema.parse(req.body);
  const { ip, userAgent } = auditContextFromRequest(req);

  const result = await authenticate(username, password, { ip, userAgent });
  if (!result.ok) {
    if (result.reason === 'locked') {
      throw new HttpError(
        423,
        ERROR_CODES.ACCOUNT_LOCKED,
        'Account is temporarily locked after too many failed attempts',
        { lockedUntil: result.lockedUntil.toISOString() },
      );
    }
    throw new HttpError(401, ERROR_CODES.INVALID_CREDENTIALS, 'Invalid username or password');
  }

  // Always issue a fresh session; drop any session the browser was already holding.
  const previous = sessionToken(req.cookies);
  if (previous) await revokeSessionByToken(previous);

  const { token, session } = await createSession(result.user.id, { ip, userAgent });
  setSessionCookie(res, token, session.expiresAt);
  res.json({ user: toPublicUser(result.user) });
});

// Works without a valid session so a stale cookie can always be cleared.
authRouter.post('/logout', async (req, res) => {
  const token = sessionToken(req.cookies);
  const userId = token ? await revokeSessionByToken(token) : null;
  if (userId) {
    await writeAudit(db, {
      ...auditContextFromRequest(req),
      actorUserId: userId,
      action: 'auth.logout',
      entityType: 'user',
      entityId: userId,
    });
  }
  clearSessionCookie(res);
  res.status(204).end();
});

authRouter.get('/me', requireAuth({ allowPendingPasswordChange: true }), (req, res) => {
  res.json({ user: toPublicUser(getAuth(req).user) });
});

authRouter.post(
  '/change-password',
  passwordChangeRateLimiter,
  requireAuth({ allowPendingPasswordChange: true }),
  async (req, res) => {
    const input = changePasswordRequestSchema.parse(req.body);
    const { user, session } = getAuth(req);
    const updated = await changeOwnPassword(user, session.id, input, auditContextFromRequest(req));
    res.json({ user: toPublicUser(updated) });
  },
);
