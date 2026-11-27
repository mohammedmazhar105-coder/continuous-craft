import { prisma } from '../db.js';

export async function recordAudit(client, { actor, action, targetType, targetId, before = null, after = null }) {
  const db = client || prisma;
  return db.auditLog.create({
    data: {
      actorId: actor?.id || null,
      action,
      targetType,
      targetId,
      before: before ?? undefined,
      after: after ?? undefined,
    },
  });
}
