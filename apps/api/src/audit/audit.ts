import type { AuditAction } from '@mylab/shared';
import type { Request } from 'express';
import type { Executor } from '../db/client';
import { auditLog } from '../db/schema';

export interface AuditContext {
  actorUserId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

export interface AuditEntry extends AuditContext {
  action: AuditAction;
  entityType?: string;
  entityId?: string;
  details?: Record<string, unknown>;
}

export function auditContextFromRequest(req: Request): AuditContext {
  return {
    actorUserId: req.auth?.user.id ?? null,
    ip: req.ip ?? null,
    userAgent: req.get('user-agent')?.slice(0, 500) ?? null,
  };
}

/**
 * Appends an audit row. Pass the open transaction as `exec` so the audit row
 * commits or rolls back together with the change it describes.
 */
export async function writeAudit(exec: Executor, entry: AuditEntry): Promise<void> {
  await exec.insert(auditLog).values({
    action: entry.action,
    actorUserId: entry.actorUserId ?? null,
    entityType: entry.entityType ?? null,
    entityId: entry.entityId ?? null,
    ip: entry.ip ?? null,
    userAgent: entry.userAgent ?? null,
    details: entry.details ?? null,
  });
}
