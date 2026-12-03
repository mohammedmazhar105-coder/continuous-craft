import { prisma } from '../db.js';
import {
  APPROVAL_MODELS,
  APPROVAL_STATUSES,
  SNAPSHOT_FIELDS,
} from '../constants.js';
import { toActivity } from '../serializers.phase67.js';

const DECISION_STATUS = {
  approve: 'approved',
  reject: 'rejected',
  pause: 'paused',
  resume: 'approved',
};

export function plain(value) {
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === 'object' && typeof value.toNumber === 'function') return value.toNumber();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item)]));
  }
  return value;
}

export function snapshotFor(type, record) {
  const fields = SNAPSHOT_FIELDS[type] || [];
  return Object.fromEntries(fields.map((field) => [field, plain(record?.[field])]));
}

export function isApprovalStatus(value) {
  return APPROVAL_STATUSES.includes(value);
}

export function contractorIsPubliclyEligible(contractor) {
  if (!contractor) return false;
  return (
    contractor.status === 'active' &&
    Number(contractor.verificationLevel) >= 1 &&
    contractor.approvalStatus !== 'paused' &&
    Boolean(contractor.approvedSnapshot)
  );
}

export function isLiveApproved(type, record, contractor) {
  if (!record?.approvedSnapshot) return false;
  if (record.approvalStatus === 'paused') return false;
  if (type === 'contractor') return contractorIsPubliclyEligible(record);
  return contractorIsPubliclyEligible(contractor);
}

export function approvalUpdateData(actor, { asDraft = false, extra = {} } = {}) {
  return {
    ...extra,
    approvalStatus: asDraft ? 'draft' : 'pending',
    submittedAt: asDraft ? null : new Date(),
    reviewedAt: null,
    reviewedById: null,
    rejectionReason: '',
  };
}

export async function writeHistory(client, { entityType, entityId, from, to, actor, reason = '' }) {
  return client.statusHistory.create({
    data: {
      entityType,
      entityId,
      fromStatus: from || null,
      toStatus: to,
      actorId: actor?.id || null,
      actorEmail: actor?.email || '',
      reason: reason || '',
    },
  });
}

async function delegate(type, client = prisma) {
  const name = APPROVAL_MODELS[type];
  if (!name || !client[name]) throw new Error(`Unknown approval type: ${type}`);
  return client[name];
}

export async function submitForApproval(type, id, actor, { asDraft = false, extra = {} } = {}) {
  return prisma.$transaction(async (tx) => {
    const model = await delegate(type, tx);
    const before = await model.findUnique({ where: { id } });
    if (!before) return null;

    const to = asDraft ? 'draft' : 'pending';
    const updated = await model.update({
      where: { id },
      data: approvalUpdateData(actor, { asDraft, extra }),
    });

    await writeHistory(tx, {
      entityType: type,
      entityId: id,
      from: before.approvalStatus,
      to,
      actor,
      reason: asDraft ? 'Saved as draft' : 'Content edited',
    });

    await tx.auditLog.create({
      data: {
        actorId: actor?.id || null,
        action: `${type}.${asDraft ? 'draft' : 'resubmit'}`,
        targetType: type,
        targetId: id,
        before: plain({ approvalStatus: before.approvalStatus }),
        after: plain({ approvalStatus: to }),
      },
    });

    return updated;
  });
}

// Exposed so Phase 7 verification decisions can reuse the existing approval
// rules inside their own transaction. The public signature is unchanged.
export async function applyDecisionInTx(tx, type, id, decision, { actor, reason = '' } = {}) {
  const targetStatus = DECISION_STATUS[decision];
  if (!targetStatus || !isApprovalStatus(targetStatus)) {
    throw new Error(`Unsupported decision: ${decision}`);
  }
  if (decision === 'reject' && !reason.trim()) {
    throw new Error('A rejection reason is required');
  }
  if (decision === 'resume') {
    // resume restores the last approved snapshot to live status.
  }

  const model = await delegate(type, tx);
  const before = await model.findUnique({ where: { id } });
  if (!before) return null;

  const update = {
    approvalStatus: targetStatus,
    reviewedAt: new Date(),
    reviewedById: actor?.id || null,
    rejectionReason: ['rejected', 'paused'].includes(targetStatus) ? reason.trim() : '',
  };

  if (decision === 'approve') {
    // Replacing the snapshot here is what makes the edit live atomically.
    update.approvedSnapshot = snapshotFor(type, before);
    update.submittedAt = null;
  }

  const updated = await model.update({ where: { id }, data: update });

  await writeHistory(tx, {
    entityType: type,
    entityId: id,
    from: before.approvalStatus,
    to: targetStatus,
    actor,
    reason: reason.trim(),
  });

  await tx.auditLog.create({
    data: {
      actorId: actor?.id || null,
      action: `${type}.${decision}`,
      targetType: type,
      targetId: id,
      before: plain({ approvalStatus: before.approvalStatus, hasLiveVersion: Boolean(before.approvedSnapshot) }),
      after: plain({ approvalStatus: targetStatus, hasLiveVersion: Boolean(updated.approvedSnapshot) }),
    },
  });

  return updated;
}

export async function applyDecision(type, id, decision, { actor, reason = '' } = {}) {
  return prisma.$transaction((tx) =>
    applyDecisionInTx(tx, type, id, decision, { actor, reason })
  );
}

export async function statusHistory(entityType, entityId) {
  return prisma.statusHistory.findMany({
    where: { entityType, entityId },
    orderBy: { changedAt: 'asc' },
  });
}

// Contractor/homeowner activity feeds expose only a display name and role for
// the actor. Admin-only history endpoints use `statusHistory` above because
// they legitimately show the acting account email.
export async function activityHistory(entityType, entityId) {
  const rows = await prisma.statusHistory.findMany({
    where: { entityType, entityId },
    include: {
      actor: {
        select: {
          name: true,
          role: true,
          contractorProfile: { select: { businessName: true } },
        },
      },
    },
    orderBy: { changedAt: 'asc' },
  });
  return rows.map(toActivity);
}

export function approvalQueueItem(type, record) {
  return {
    id: record.id,
    type,
    status: record.approvalStatus,
    rejectionReason: record.rejectionReason || '',
    submittedAt: record.submittedAt,
    reviewedAt: record.reviewedAt,
    hasLiveVersion: Boolean(record.approvedSnapshot),
    data: plain(record),
  };
}
