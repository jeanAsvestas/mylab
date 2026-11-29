export const AUDIT_ACTIONS = [
  'auth.login_succeeded',
  'auth.login_failed',
  'auth.login_blocked',
  'auth.account_locked',
  'auth.logout',
  'auth.password_changed',
  'user.created',
  'user.updated',
  'user.password_reset',
  'user.deactivated',
  'user.reactivated',
  'user.unlocked',
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];
