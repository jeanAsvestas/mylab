import type { Session, User } from '../db/schema';

declare global {
  namespace Express {
    interface Request {
      /** Set by `requireAuth`. */
      auth?: { user: User; session: Session };
    }
  }
}
