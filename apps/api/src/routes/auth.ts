import { Router } from 'express';
import { toPublicUser } from '../auth/public-user';
import { getAuth, requireAuth } from '../middleware/auth';

export const authRouter = Router();

authRouter.get('/me', requireAuth({ allowPendingPasswordChange: true }), (req, res) => {
  res.json({ user: toPublicUser(getAuth(req).user) });
});
