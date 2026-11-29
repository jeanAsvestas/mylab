import { createUserRequestSchema, ERROR_CODES, updateUserRequestSchema } from '@mylab/shared';
import { type Request, Router } from 'express';
import { z } from 'zod';
import { auditContextFromRequest } from '../audit/audit';
import { toPublicUser } from '../auth/public-user';
import { HttpError } from '../http/errors';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  createUser,
  listUsers,
  resetUserPassword,
  setUserActive,
  unlockUser,
  updateUser,
} from '../users/service';

export const usersRouter = Router();

usersRouter.use(requireAuth(), requireRole('admin'));

function userId(req: Request): string {
  const parsed = z.uuid().safeParse(req.params.id);
  if (!parsed.success) throw new HttpError(404, ERROR_CODES.NOT_FOUND, 'User not found');
  return parsed.data;
}

usersRouter.get('/', async (_req, res) => {
  res.json({ users: (await listUsers()).map(toPublicUser) });
});

usersRouter.post('/', async (req, res) => {
  const input = createUserRequestSchema.parse(req.body);
  const { user, temporaryPassword } = await createUser(input, auditContextFromRequest(req));
  res.status(201).json({ user: toPublicUser(user), temporaryPassword });
});

usersRouter.patch('/:id', async (req, res) => {
  const input = updateUserRequestSchema.parse(req.body);
  const user = await updateUser(userId(req), input, auditContextFromRequest(req));
  res.json({ user: toPublicUser(user) });
});

usersRouter.post('/:id/reset-password', async (req, res) => {
  const { user, temporaryPassword } = await resetUserPassword(
    userId(req),
    auditContextFromRequest(req),
  );
  res.json({ user: toPublicUser(user), temporaryPassword });
});

usersRouter.post('/:id/deactivate', async (req, res) => {
  const user = await setUserActive(userId(req), false, auditContextFromRequest(req));
  res.json({ user: toPublicUser(user) });
});

usersRouter.post('/:id/reactivate', async (req, res) => {
  const user = await setUserActive(userId(req), true, auditContextFromRequest(req));
  res.json({ user: toPublicUser(user) });
});

usersRouter.post('/:id/unlock', async (req, res) => {
  const user = await unlockUser(userId(req), auditContextFromRequest(req));
  res.json({ user: toPublicUser(user) });
});
