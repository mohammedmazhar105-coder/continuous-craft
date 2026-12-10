import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { prisma } from '../../db.js';
import { revokeUserSessions } from '../../middleware/auth.js';
import { fail } from '../workflow.js';
import { recordAudit } from '../audit.js';
import { applyDecisionInTx, writeHistory } from '../approval.js';
import { toAdminContractor, toAdminPhoto, toIssue } from '../../serializers.js';
import {
  plain,
  toActivity,
  toAuditLog,
  toFeeExtended,
  toPlatformSetting,
  toUserSafe,
  toVerificationReview,
} from '../../serializers.phase67.js';
import { assertActiveActor } from './access.js';
import { notifyUsers } from './notifications.js';
import { buildReport } from './reports.js';
import { restoreMilestoneAfterIssue } from '../projectWork.js';
import {
  SETTING_KEYS,
  paginationMeta,
  settingValues,
} from '../../validation.phase67.js';

const userInclude = {
  contractorProfile: true,
  _count: {
    select: {
      briefs: true,
      projects: true,
      issuesRaised: true,
      assignedIssues: true,
      reviews: true,
      auditLogs: true,
      notifications: true,
    },
  },
};

async function adminActor(actor) {
  await assertActiveActor(prisma, actor);
  if (actor.role !== 'admin') fail('Admin access required', 403);
  return actor;
}

export async function adminDashboard(actor) {
  await adminActor(actor);
  const [
    users,
    homeowners,
    contractors,
    pendingContractorVerification,
    activeProjects,
    projectsNeedingAttention,
    openIssues,
    pendingMilestoneApprovals,
    paymentRecords,
    outstandingProposedFees,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { role: 'homeowner' } }),
    prisma.user.count({ where: { role: 'contractor' } }),
    prisma.contractorProfile.count({ where: { approvalStatus: 'pending' } }),
    prisma.project.count({ where: { status: 'active' } }),
    prisma.project.count({
      where: {
        OR: [
          { status: 'paused' },
          { issues: { some: { status: { in: ['open', 'in_progress'] } } } },
          { milestones: { some: { status: 'submitted' } } },
        ],
      },
    }),
    prisma.issue.count({ where: { status: { in: ['open', 'in_progress'] } } }),
    prisma.milestone.count({ where: { status: 'submitted' } }),
    prisma.payment.count(),
    prisma.fee.count({
      where: {
        status: 'recorded',
        payment: { status: 'received', confirmations: { none: {} } },
      },
    }),
  ]);
  return {
    users,
    homeowners,
    contractors,
    pendingContractorVerification,
    activeProjects,
    projectsNeedingAttention,
    openIssues,
    pendingMilestoneApprovals,
    paymentRecords,
    outstandingProposedFees,
  };
}

export async function listUsers(actor, filters = {}) {
  await adminActor(actor);
  const where = {};
  if (filters.role) where.role = filters.role;
  if (filters.status) where.status = filters.status;
  if (filters.search) {
    where.OR = [
      { email: { contains: filters.search, mode: 'insensitive' } },
      { name: { contains: filters.search, mode: 'insensitive' } },
    ];
  }
  const page = filters.page || 1;
  const limit = filters.limit || 50;
  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      include: userInclude,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return { users: users.map(toUserSafe), pagination: paginationMeta(page, limit, total) };
}

/**
 * Issue a one-time temporary password. The plaintext is returned exactly once
 * from this call and is never persisted or written to the audit log; only a
 * bcrypt hash is stored and every existing session is revoked.
 */
export async function resetUserPassword(actor, userId, input = {}) {
  await adminActor(actor);
  const temporaryPassword = `Cc-${crypto.randomBytes(15).toString('base64url')}`;
  const passwordHash = await bcrypt.hash(temporaryPassword, 12);

  const user = await prisma.$transaction(async (tx) => {
    const before = await tx.user.findUnique({ where: { id: userId } });
    if (!before) fail('User not found', 404);
    if (before.id === actor.id) {
      fail('Use the change-password screen to change your own password', 400);
    }

    const updated = await tx.user.update({
      where: { id: userId },
      data: { passwordHash, mustChangePassword: true },
      include: userInclude,
    });
    await revokeUserSessions(tx, userId);
    await recordAudit(tx, {
      actor,
      action: 'user.password_reset',
      targetType: 'user',
      targetId: userId,
      before: { mustChangePassword: Boolean(before.mustChangePassword) },
      after: {
        mustChangePassword: true,
        reason: input.reason || '',
        targetEmail: before.email,
      },
    });
    return updated;
  });

  return {
    user: toUserSafe(user),
    temporaryPassword,
    mustChangePassword: true,
  };
}

export async function getUser(actor, userId) {
  await adminActor(actor);
  const user = await prisma.user.findUnique({ where: { id: userId }, include: userInclude });
  if (!user) fail('User not found', 404);
  return toUserSafe(user);
}

export async function changeUserStatus(actor, userId, input) {
  await adminActor(actor);
  if (userId === actor.id) fail('You cannot change your own account status', 400);

  return prisma.$transaction(async (tx) => {
    const before = await tx.user.findUnique({ where: { id: userId } });
    if (!before) fail('User not found', 404);
    if (before.status === input.status) {
      fail(`Account is already ${input.status}`, 409);
    }
    await tx.user.update({ where: { id: userId }, data: { status: input.status } });
    await writeHistory(tx, {
      entityType: 'user',
      entityId: userId,
      from: before.status,
      to: input.status,
      actor,
      reason: input.reason,
    });
    await recordAudit(tx, {
      actor,
      action: 'user.status_changed',
      targetType: 'user',
      targetId: userId,
      before: { status: before.status },
      after: { status: input.status, reason: input.reason },
    });
    await notifyUsers(tx, [userId], {
      type: 'account_status_changed',
      title: input.status === 'suspended' ? 'Account suspended' : 'Account reactivated',
      body: input.status === 'suspended' ? input.reason : 'Your account is active again.',
      entityType: 'user',
      entityId: userId,
    });
    return toUserSafe(await tx.user.findUnique({ where: { id: userId }, include: userInclude }));
  });
}

export async function verificationQueue(actor, filters = {}) {
  await adminActor(actor);
  const where = {};
  if (filters.status) where.approvalStatus = filters.status;
  if (filters.level !== undefined) where.verificationLevel = filters.level;
  const contractors = await prisma.contractorProfile.findMany({
    where,
    include: {
      user: { select: { id: true, email: true, status: true } },
      udyamCheckedBy: { select: { id: true, email: true } },
      photos: { orderBy: { createdAt: 'desc' } },
      verificationReviews: { orderBy: { createdAt: 'desc' } },
    },
    orderBy: { createdAt: 'desc' },
  });
  return contractors.map((contractor) => {
    const latest = contractor.verificationReviews[0] || null;
    return {
      ...toAdminContractor(contractor),
      account: contractor.user
        ? { id: contractor.user.id, email: contractor.user.email, status: contractor.user.status }
        : null,
      documents: contractor.photos.map(toAdminPhoto),
      verificationReviewCount: contractor.verificationReviews.length,
      latestVerificationReview: latest
        ? {
            id: latest.id,
            level: latest.level,
            decision: latest.decision,
            notes: latest.notes,
            createdAt: latest.createdAt,
          }
        : null,
    };
  });
}

export async function decideVerification(actor, contractorId, input) {
  await adminActor(actor);
  return prisma.$transaction(async (tx) => {
    const before = await tx.contractorProfile.findUnique({
      where: { id: contractorId },
      include: { user: { select: { id: true, email: true } } },
    });
    if (!before) fail('Contractor not found', 404);

    // Reuse the existing approval service for the decisions it already models.
    if (['approved', 'rejected'].includes(input.decision)) {
      await applyDecisionInTx(
        tx,
        'contractor',
        contractorId,
        input.decision === 'approved' ? 'approve' : 'reject',
        { actor, reason: input.notes }
      );
    }

    const verificationLevel =
      input.decision === 'approved'
        ? input.level
        : input.decision === 'rejected'
          ? 0
          : before.verificationLevel;
    await tx.contractorProfile.update({
      where: { id: contractorId },
      data: { verificationLevel },
    });

    const review = await tx.verificationReview.create({
      data: {
        contractorId,
        reviewerId: actor.id,
        level: input.level,
        decision: input.decision,
        checklist: input.checklist,
        notes: input.notes,
      },
    });
    await writeHistory(tx, {
      entityType: 'verification',
      entityId: contractorId,
      from: String(before.verificationLevel),
      to: input.decision,
      actor,
      reason: input.notes,
    });
    await recordAudit(tx, {
      actor,
      action: 'verification.decision',
      targetType: 'contractor',
      targetId: contractorId,
      before: {
        verificationLevel: before.verificationLevel,
        approvalStatus: before.approvalStatus,
      },
      after: {
        verificationLevel,
        requestedLevel: input.level,
        decision: input.decision,
        notes: input.notes,
      },
    });
    if (before.userId) {
      await notifyUsers(tx, [before.userId], {
        type: 'verification_decision',
        title: `Verification ${input.decision.replace('_', ' ')}`,
        body: input.notes || `Verification level ${input.level} was requested.`,
        entityType: 'verification',
        entityId: review.id,
      });
    }
    const stored = await tx.verificationReview.findUnique({
      where: { id: review.id },
      include: { reviewer: { select: { email: true } } },
    });
    const contractor = await tx.contractorProfile.findUnique({
      where: { id: contractorId },
      include: { udyamCheckedBy: { select: { id: true, email: true } } },
    });
    return {
      review: toVerificationReview(stored),
      contractor: toAdminContractor(contractor),
    };
  });
}

// Udyam checking is deliberately separate from verification decisions: it does
// not change verificationLevel, approvalStatus, the approved snapshot or any
// public field. Only an admin can record or clear it.
export async function setUdyamCheck(actor, contractorId, input) {
  await adminActor(actor);
  return prisma.$transaction(async (tx) => {
    const before = await tx.contractorProfile.findUnique({ where: { id: contractorId } });
    if (!before) fail('Contractor not found', 404);
    if (input.checked && !before.udyamNumber) {
      fail('Add a Udyam number before marking it checked', 400);
    }

    const updated = await tx.contractorProfile.update({
      where: { id: contractorId },
      data: input.checked
        ? { udyamChecked: true, udyamCheckedById: actor.id, udyamCheckedAt: new Date() }
        : { udyamChecked: false, udyamCheckedById: null, udyamCheckedAt: null },
      include: { udyamCheckedBy: { select: { id: true, email: true } } },
    });

    await recordAudit(tx, {
      actor,
      action: input.checked ? 'contractor.udyam_checked' : 'contractor.udyam_unchecked',
      targetType: 'contractor',
      targetId: contractorId,
      before: { udyamChecked: Boolean(before.udyamChecked) },
      after: { udyamChecked: Boolean(updated.udyamChecked) },
    });

    return toAdminContractor(updated);
  });
}

export async function verificationHistory(actor, contractorId) {
  await adminActor(actor);
  const contractor = await prisma.contractorProfile.findUnique({
    where: { id: contractorId },
    select: { id: true },
  });
  if (!contractor) fail('Contractor not found', 404);
  const [reviews, history] = await Promise.all([
    prisma.verificationReview.findMany({
      where: { contractorId },
      include: { reviewer: { select: { id: true, email: true } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.statusHistory.findMany({
      where: { entityId: contractorId, entityType: { in: ['contractor', 'verification'] } },
      orderBy: { changedAt: 'desc' },
    }),
  ]);
  return {
    reviews: reviews.map(toVerificationReview),
    history: history.map(toActivity),
  };
}

const SETTING_DESCRIPTIONS = {
  approvalWindowDays: 'Operational target window for internal approvals (display only).',
  notificationDefaults: 'Default in-app notification preferences for new accounts.',
  operationalNotes: 'Internal operational notes shown to administrators.',
  proposedFeeDefaults:
    'Legacy proposed fee percentages for display only. Never applied to agreements or fee records.',
  homeownerFeeRate:
    'Platform fee rate applied to the homeowner side on new agreements only (0-0.30). Existing agreements keep their snapshotted rate.',
  contractorFeeRate:
    'Platform fee rate applied to the contractor side on new agreements only (0-0.30). Existing agreements keep their snapshotted rate.',
};

const SETTING_DEFAULTS = {
  approvalWindowDays: 7,
  notificationDefaults: { inApp: true, milestones: true, issues: true, payments: true },
  operationalNotes: '',
  proposedFeeDefaults: {
    homeownerFeeRate: 0.05,
    contractorFeeRate: 0.1,
    disclosure: 'Proposed terms only; display-only.',
  },
  homeownerFeeRate: 0,
  contractorFeeRate: 0.1,
};

export async function getPlatformFeeRates(client = prisma) {
  const rows = await client.platformSetting.findMany({
    where: { key: { in: ['homeownerFeeRate', 'contractorFeeRate'] } },
  });
  const byKey = new Map(rows.map((row) => [row.key, row]));
  return {
    homeownerFeeRate: settingValues.homeownerFeeRate.parse(
      byKey.get('homeownerFeeRate')?.value ?? SETTING_DEFAULTS.homeownerFeeRate
    ),
    contractorFeeRate: settingValues.contractorFeeRate.parse(
      byKey.get('contractorFeeRate')?.value ?? SETTING_DEFAULTS.contractorFeeRate
    ),
  };
}

export async function getSettings(actor) {
  await adminActor(actor);
  const rows = await prisma.platformSetting.findMany({ orderBy: { key: 'asc' } });
  const byKey = new Map(rows.map((row) => [row.key, row]));
  return SETTING_KEYS.map((key) => {
    const stored = byKey.get(key);
    if (stored) return toPlatformSetting(stored);
    return toPlatformSetting(
      {
        key,
        value: SETTING_DEFAULTS[key],
        description: SETTING_DESCRIPTIONS[key],
        updatedAt: null,
      },
      'default'
    );
  });
}

export async function updateSettings(actor, input) {
  await adminActor(actor);
  return prisma.$transaction(async (tx) => {
    const updated = [];
    for (const item of input.settings) {
      const value = settingValues[item.key].parse(item.value);
      const before = await tx.platformSetting.findUnique({ where: { key: item.key } });
      const saved = await tx.platformSetting.upsert({
        where: { key: item.key },
        create: {
          key: item.key,
          value,
          description: SETTING_DESCRIPTIONS[item.key],
          updatedById: actor.id,
        },
        update: { value, updatedById: actor.id },
      });
      await recordAudit(tx, {
        actor,
        action: 'settings.updated',
        targetType: 'platform_setting',
        targetId: saved.id,
        before: before ? { key: item.key, value: plain(before.value) } : null,
        after: { key: item.key, value: plain(value) },
      });
      updated.push(toPlatformSetting(saved));
    }
    return updated;
  });
}

export async function auditLogs(actor, query) {
  await adminActor(actor);
  const where = {};
  if (query.actorId) where.actorId = query.actorId;
  if (query.action) where.action = { contains: query.action, mode: 'insensitive' };
  if (query.targetType) where.targetType = { contains: query.targetType, mode: 'insensitive' };
  if (query.from || query.to) {
    where.createdAt = {
      ...(query.from ? { gte: query.from } : {}),
      ...(query.to ? { lte: query.to } : {}),
    };
  }
  const page = query.page || 1;
  const limit = query.limit || 50;
  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      include: { actor: { select: { email: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return {
    items: rows.map(toAuditLog),
    pagination: paginationMeta(page, limit, total),
  };
}

export async function listAdminFees(actor, filters = {}) {
  await adminActor(actor);
  const where = {};
  if (filters.payerRole) where.payerRole = filters.payerRole;
  if (filters.status) where.status = filters.status;
  const fees = await prisma.fee.findMany({
    where,
    include: {
      payment: {
        include: {
          milestone: { include: { project: true } },
          confirmations: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
  return fees.map(toFeeExtended);
}

export async function assignIssue(actor, issueId, input) {
  await adminActor(actor);
  return prisma.$transaction(async (tx) => {
    const issue = await tx.issue.findUnique({
      where: { id: issueId },
      include: { project: { include: { contractor: true } } },
    });
    if (!issue) fail('Issue not found', 404);
    const admin = await tx.user.findFirst({
      where: { id: input.adminId, role: 'admin', status: 'active' },
    });
    if (!admin) fail('An active administrator is required', 400);

    const updated = await tx.issue.update({
      where: { id: issueId },
      data: { assignedAdminId: admin.id },
    });
    await writeHistory(tx, {
      entityType: 'issue',
      entityId: issueId,
      from: issue.status,
      to: issue.status,
      actor,
      reason: `Assigned to ${admin.email}`,
    });
    await recordAudit(tx, {
      actor,
      action: 'issue.assigned',
      targetType: 'issue',
      targetId: issueId,
      before: { assignedAdminId: issue.assignedAdminId || null },
      after: { assignedAdminId: admin.id },
    });
    await notifyUsers(tx, [admin.id], {
      type: 'issue_assigned',
      title: 'Issue assigned to you',
      body: issue.title,
      entityType: 'issue',
      entityId: issueId,
      category: 'issues',
    });
    return toIssue(updated);
  });
}

export async function decideIssue(actor, issueId, input) {
  await adminActor(actor);
  const nextStatus = input.decision === 'fix_recheck' ? 'in_progress' : 'resolved';
  return prisma.$transaction(async (tx) => {
    const issue = await tx.issue.findUnique({
      where: { id: issueId },
      include: { project: { include: { contractor: true } } },
    });
    if (!issue) fail('Issue not found', 404);

    const now = new Date();
    const updated = await tx.issue.update({
      where: { id: issueId },
      data: {
        status: nextStatus,
        decision: input.decision,
        decisionReason: input.reason,
        resolvedById: nextStatus === 'resolved' ? actor.id : null,
        resolvedAt: nextStatus === 'resolved' ? now : null,
      },
    });
    await restoreMilestoneAfterIssue(tx, issue, nextStatus, actor, input.reason);
    const detail = input.reason;
    await writeHistory(tx, {
      entityType: 'issue',
      entityId: issueId,
      from: issue.status,
      to: nextStatus,
      actor,
      reason: `${input.decision}: ${detail}`,
    });
    await recordAudit(tx, {
      actor,
      action: 'issue.decision',
      targetType: 'issue',
      targetId: issueId,
      before: { status: issue.status, decision: issue.decision || '' },
      after: {
        status: nextStatus,
        decision: input.decision,
        reason: input.reason,
        resolvedById: nextStatus === 'resolved' ? actor.id : null,
        resolvedAt: nextStatus === 'resolved' ? now : null,
      },
    });
    const recipients = [
      issue.project.homeownerId,
      issue.project.contractor?.userId || null,
    ];
    await notifyUsers(tx, recipients, {
      type: 'issue_decision',
      title: `Issue decision: ${input.decision.replaceAll('_', ' ')}`,
      body: detail.slice(0, 500),
      entityType: 'issue',
      entityId: issueId,
      category: 'issues',
      actorId: actor.id,
    });
    return toIssue(updated);
  });
}

export async function adminReport(actor, input) {
  await adminActor(actor);
  return buildReport(input.report, input);
}
