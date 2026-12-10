// Company-collected milestone payment rules.
//
// Homeowner pays the next unpaid milestone to Continuous Craft. An admin records
// the receipt, later records the release to the contractor (amount minus the
// snapshotted contractor fee), and records refunds/settlements. Every money
// event is an append-only PaymentLedgerEntry written through a provider.

import { z } from 'zod';
import { prisma } from '../db.js';
import { fail } from './workflow.js';
import { recordAudit } from './audit.js';
import { writeHistory } from './approval.js';
import { assertActiveActor, assertNoActiveIssue } from './phase67/access.js';
import { adminRecipientIds, notifyUsers } from './phase67/notifications.js';
import { getPaymentProvider } from './paymentProvider.js';
import {
  MILESTONE_APPROVAL_WINDOW_DAYS,
  TERMINAL_MILESTONE_STATUSES,
  approvalDeadline,
} from './paymentConfig.js';
import {
  cancellationPreviewSchema,
  cancellationSettlementSchema,
  fundingSchema,
  milestoneDecisionSchema,
  refundSchema,
  releaseSchema,
} from '../validation.payments.js';

const number = (value) => Number(value);
const money = (value) => Math.round(number(value) * 100) / 100;

const moneyMilestoneInclude = {
  project: {
    include: {
      contractor: true,
      homeowner: true,
      agreements: { where: { status: 'accepted' }, orderBy: { version: 'desc' }, take: 1 },
    },
  },
  ledgerEntries: { orderBy: { createdAt: 'asc' } },
  issues: { orderBy: { createdAt: 'desc' } },
  proofs: { orderBy: { createdAt: 'asc' } },
};

function partyIds(project) {
  return [project.homeownerId, project.contractor?.userId || null].filter(Boolean);
}

async function assertAdmin(actor, client = prisma) {
  await assertActiveActor(client, actor);
  if (actor.role !== 'admin') fail('Admin access required', 403);
  return actor;
}

async function loadMilestone(tx, milestoneId) {
  const milestone = await tx.milestone.findUnique({
    where: { id: milestoneId },
    include: moneyMilestoneInclude,
  });
  if (!milestone) fail('Milestone not found', 404);
  return milestone;
}

async function acceptedAgreement(tx, projectId) {
  const agreement = await tx.agreement.findFirst({
    where: { projectId, status: 'accepted' },
    orderBy: { version: 'desc' },
  });
  if (!agreement) fail('No accepted agreement snapshot is available for this project', 409);
  return agreement;
}

async function fundingEntry(tx, milestoneId) {
  return tx.paymentLedgerEntry.findFirst({
    where: { milestoneId, type: 'homeowner_funding' },
    orderBy: { createdAt: 'asc' },
  });
}

async function hasEntry(tx, milestoneId, type) {
  const row = await tx.paymentLedgerEntry.findFirst({
    where: { milestoneId, type },
    select: { id: true },
  });
  return Boolean(row);
}

async function assertEarlierMilestonesFunded(tx, milestone) {
  const earlier = await tx.milestone.findMany({
    where: { projectId: milestone.projectId, sequence: { lt: milestone.sequence } },
    select: { id: true, sequence: true },
    orderBy: { sequence: 'asc' },
  });
  if (!earlier.length) return;
  const funded = await tx.paymentLedgerEntry.findMany({
    where: {
      milestoneId: { in: earlier.map((row) => row.id) },
      type: 'homeowner_funding',
    },
    select: { milestoneId: true },
  });
  const fundedIds = new Set(funded.map((row) => row.milestoneId));
  const unfunded = earlier.find((row) => !fundedIds.has(row.id));
  if (unfunded) {
    fail(
      `Fund milestones in order. Stage ${unfunded.sequence} must be funded first.`,
      409
    );
  }
}

export function computeSettlement({ fundedAmount, completedWorkValue, contractorFeeRate }) {
  const funded = money(fundedAmount);
  const completed = money(completedWorkValue);
  if (!Number.isFinite(completed) || completed < 0) fail('Invalid completed-work value', 400);
  if (completed > funded) {
    fail('Completed-work value cannot exceed the funded amount for this milestone', 400);
  }
  const fee = money(completed * money(contractorFeeRate));
  const contractorPayout = money(completed - fee);
  const homeownerRefund = money(funded - completed);
  const status =
    homeownerRefund > 0 && contractorPayout > 0
      ? 'partially_settled'
      : homeownerRefund > 0
        ? 'refunded'
        : 'released';
  return { funded, completed, fee, contractorPayout, homeownerRefund, status };
}

/**
 * Compute-on-read 3-day approval deadline. Idempotently moves a milestone from
 * completed_pending_approval to needs_staff_review once the window has elapsed.
 * It never approves. Safe to call inside any transaction that has the milestone.
 */
export async function applyApprovalDeadline(tx, milestone, now = new Date()) {
  if (!milestone || milestone.status !== 'completed_pending_approval') return milestone;
  const deadline = approvalDeadline(milestone.completionSubmittedAt);
  if (!deadline || now < deadline) return milestone;

  const changed = await tx.milestone.updateMany({
    where: { id: milestone.id, status: 'completed_pending_approval' },
    data: { status: 'needs_staff_review' },
  });
  if (!changed.count) return milestone;

  await writeHistory(tx, {
    entityType: 'milestone',
    entityId: milestone.id,
    from: 'completed_pending_approval',
    to: 'needs_staff_review',
    reason: `${MILESTONE_APPROVAL_WINDOW_DAYS}-day homeowner approval window elapsed`,
  });
  await recordAudit(tx, {
    actor: null,
    action: 'milestone.needs_staff_review',
    targetType: 'milestone',
    targetId: milestone.id,
    before: { status: 'completed_pending_approval' },
    after: {
      status: 'needs_staff_review',
      approvalWindowDays: MILESTONE_APPROVAL_WINDOW_DAYS,
    },
  });
  const project =
    milestone.project ||
    (await tx.project.findUnique({
      where: { id: milestone.projectId },
      include: { contractor: true, homeowner: true },
    }));
  const admins = await adminRecipientIds(tx);
  await notifyUsers(tx, [...partyIds(project), ...admins], {
    type: 'milestone_needs_staff_review',
    title: 'Milestone needs staff review',
    body: `${milestone.title} passed the ${MILESTONE_APPROVAL_WINDOW_DAYS}-day approval window without a homeowner decision.`,
    entityType: 'milestone',
    entityId: milestone.id,
    category: 'milestones',
  });
  return { ...milestone, status: 'needs_staff_review' };
}

/**
 * Materializes approval deadlines for already-loaded projects (each milestone
 * may carry its parent project). Returns true when at least one status changed,
 * so callers can refetch stale read models.
 */
export async function applyProjectDeadlines(projects) {
  const pending = [];
  for (const project of projects || []) {
    for (const milestone of project.milestones || []) {
      if (milestone.status === 'completed_pending_approval') {
        pending.push(
          project.homeownerId ? { ...milestone, project } : milestone
        );
      }
    }
  }
  if (!pending.length) return false;
  return prisma.$transaction(async (tx) => {
    let changed = false;
    for (const milestone of pending) {
      const result = await applyApprovalDeadline(tx, milestone);
      if (result?.status === 'needs_staff_review') changed = true;
    }
    return changed;
  });
}

// ---------------------------------------------------------------------------
// Admin money events
// ---------------------------------------------------------------------------

export async function fundMilestone(actor, milestoneId, input) {
  await assertAdmin(actor);
  const data = fundingSchema.parse(input || {});
  return prisma.$transaction(async (tx) => {
    const milestone = await loadMilestone(tx, milestoneId);
    if (await fundingEntry(tx, milestoneId) || milestone.status === 'funded') {
      fail('This milestone has already been funded', 409);
    }
    if (!['awaiting_payment', 'pending'].includes(milestone.status)) {
      fail('This milestone is not awaiting payment', 409);
    }
    if (money(data.amount) !== money(milestone.amount)) {
      fail('Funding amount must match the milestone amount exactly', 400);
    }
    await assertEarlierMilestonesFunded(tx, milestone);
    const agreement = await acceptedAgreement(tx, milestone.projectId);
    const provider = getPaymentProvider();
    const now = new Date();
    // Claim the state change atomically. A concurrent request that read the
    // same status will not match this WHERE clause and fails cleanly.
    const claimed = await tx.milestone.updateMany({
      where: { id: milestoneId, status: { in: ['awaiting_payment', 'pending'] } },
      data: { status: 'funded', fundedAt: now },
    });
    if (!claimed.count) fail('This milestone is no longer awaiting payment', 409);
    const entry = await provider.recordFunding(tx, {
      actor,
      projectId: milestone.projectId,
      milestoneId,
      amount: data.amount,
      reference: data.reference,
      note: data.note,
    });
    if (milestone.project.status === 'planning') {
      await tx.project.update({
        where: { id: milestone.projectId },
        data: { status: 'active', startedAt: milestone.project.startedAt || now },
      });
      await writeHistory(tx, {
        entityType: 'project',
        entityId: milestone.projectId,
        from: milestone.project.status,
        to: 'active',
        actor,
        reason: 'First milestone funded',
      });
    }
    await writeHistory(tx, {
      entityType: 'milestone',
      entityId: milestoneId,
      from: milestone.status,
      to: 'funded',
      actor,
      reason: `Paid to Continuous Craft: ${data.reference}`,
    });
    await recordAudit(tx, {
      actor,
      action: 'milestone.funded',
      targetType: 'milestone',
      targetId: milestoneId,
      before: { status: milestone.status },
      after: {
        status: 'funded',
        amount: money(data.amount),
        reference: data.reference,
        contractorFeeRate: money(agreement.contractorFeeRate),
      },
    });
    await notifyUsers(tx, partyIds(milestone.project), {
      type: 'milestone_funded',
      title: 'Milestone payment received',
      body: `${milestone.title} is now funded. The contractor can start work.`,
      entityType: 'milestone',
      entityId: milestoneId,
      category: 'payments',
      actorId: actor.id,
    });
    return {
      milestone: await loadMilestone(tx, milestoneId),
      ledgerEntry: entry,
    };
  });
}

export async function releaseMilestone(actor, milestoneId, input) {
  await assertAdmin(actor);
  const data = releaseSchema.parse(input || {});
  return prisma.$transaction(async (tx) => {
    const milestone = await loadMilestone(tx, milestoneId);
    if (milestone.status !== 'approved') {
      fail('Only an approved milestone can be released', 409);
    }
    if (!milestone.fundedAt) {
      fail('This milestone was not funded through the company collection flow', 409);
    }
    const funding = await fundingEntry(tx, milestoneId);
    if (!funding) fail('No recorded homeowner funding for this milestone', 409);
    if (await hasEntry(tx, milestoneId, 'contractor_release')) {
      fail('This milestone has already been released', 409);
    }
    await assertNoActiveIssue(tx, milestone.projectId, milestoneId, 'release');

    const agreement = await acceptedAgreement(tx, milestone.projectId);
    const gross = money(milestone.amount);
    const fee = money(gross * money(agreement.contractorFeeRate));
    const net = money(gross - fee);
    if (money(data.amount) !== net) {
      fail(`Release amount must equal ${net} (milestone amount minus contractor fee)`, 400);
    }

    const provider = getPaymentProvider();
    const now = new Date();
    const claimed = await tx.milestone.updateMany({
      where: { id: milestoneId, status: 'approved' },
      data: { status: 'released', releasedAt: now },
    });
    if (!claimed.count) fail('This milestone has already been released', 409);
    const release = await provider.recordRelease(tx, {
      actor,
      projectId: milestone.projectId,
      milestoneId,
      amount: net,
      reference: data.reference,
      note: data.note,
    });
    const feeEntry =
      fee > 0
        ? await provider.recordFee(tx, {
            actor,
            projectId: milestone.projectId,
            milestoneId,
            amount: fee,
            reference: data.reference,
            note: data.note,
          })
        : null;
    await writeHistory(tx, {
      entityType: 'milestone',
      entityId: milestoneId,
      from: 'approved',
      to: 'released',
      actor,
      reason: `Released to contractor: ${data.reference}`,
    });
    await recordAudit(tx, {
      actor,
      action: 'milestone.released',
      targetType: 'milestone',
      targetId: milestoneId,
      before: { status: 'approved' },
      after: {
        status: 'released',
        gross,
        contractorFeeRate: money(agreement.contractorFeeRate),
        fee,
        contractorNet: net,
        reference: data.reference,
      },
    });
    await notifyUsers(tx, partyIds(milestone.project), {
      type: 'milestone_released',
      title: 'Payment released to contractor',
      body: `${milestone.title}: ${net} released to the contractor after the agreed fee.`,
      entityType: 'milestone',
      entityId: milestoneId,
      category: 'payments',
      actorId: actor.id,
    });
    return {
      milestone: await loadMilestone(tx, milestoneId),
      ledgerEntries: [release, feeEntry].filter(Boolean),
    };
  });
}

export async function refundMilestone(actor, milestoneId, input) {
  await assertAdmin(actor);
  const data = refundSchema.parse(input || {});
  return prisma.$transaction(async (tx) => {
    const milestone = await loadMilestone(tx, milestoneId);
    if (TERMINAL_MILESTONE_STATUSES.includes(milestone.status)) {
      fail('This milestone is already settled', 409);
    }
    const funding = await fundingEntry(tx, milestoneId);
    if (!funding) fail('No recorded homeowner funding for this milestone', 409);
    if (await hasEntry(tx, milestoneId, 'homeowner_refund')) {
      fail('This milestone has already been refunded', 409);
    }
    if (await hasEntry(tx, milestoneId, 'contractor_release')) {
      fail('This milestone has already been released and cannot be refunded in full', 409);
    }
    const funded = money(funding.amount);
    if (money(data.amount) !== funded) {
      fail(`Refund amount must equal the funded amount, ${funded}`, 400);
    }
    const provider = getPaymentProvider();
    const now = new Date();
    const claimed = await tx.milestone.updateMany({
      where: { id: milestoneId, status: { notIn: TERMINAL_MILESTONE_STATUSES } },
      data: { status: 'refunded', settledAt: now },
    });
    if (!claimed.count) fail('This milestone is already settled', 409);
    const entry = await provider.recordRefund(tx, {
      actor,
      projectId: milestone.projectId,
      milestoneId,
      amount: data.amount,
      reference: data.reference,
      note: data.note,
    });
    await closeMilestoneIssues(tx, milestone, actor, data.note || data.reason || 'Milestone refunded', now, 'refund');
    await writeHistory(tx, {
      entityType: 'milestone',
      entityId: milestoneId,
      from: milestone.status,
      to: 'refunded',
      actor,
      reason: `Refunded to homeowner: ${data.reference}`,
    });
    await recordAudit(tx, {
      actor,
      action: 'milestone.refunded',
      targetType: 'milestone',
      targetId: milestoneId,
      before: { status: milestone.status },
      after: {
        status: 'refunded',
        amount: money(data.amount),
        reference: data.reference,
      },
    });
    await notifyUsers(tx, partyIds(milestone.project), {
      type: 'milestone_refunded',
      title: 'Payment refunded to homeowner',
      body: `${milestone.title}: ${money(data.amount)} refunded to the homeowner.`,
      entityType: 'milestone',
      entityId: milestoneId,
      category: 'payments',
      actorId: actor.id,
    });
    return { milestone: await loadMilestone(tx, milestoneId), ledgerEntry: entry };
  });
}

// ---------------------------------------------------------------------------
// Dispute / staff review decisions
// ---------------------------------------------------------------------------

async function resolveMilestoneIssues(tx, milestone, actor, decision, reason, now) {
  const open = milestone.issues.filter((issue) => ['open', 'in_progress'].includes(issue.status));
  for (const issue of open) {
    const nextStatus = decision === 'redo' ? 'in_progress' : 'resolved';
    await tx.issue.update({
      where: { id: issue.id },
      data: {
        status: nextStatus,
        decision,
        decisionReason: reason,
        resolvedById: actor.id,
        resolvedAt: now,
      },
    });
    await writeHistory(tx, {
      entityType: 'issue',
      entityId: issue.id,
      from: issue.status,
      to: nextStatus,
      actor,
      reason: `${decision}: ${reason}`,
    });
  }
  return open;
}

async function closeMilestoneIssues(tx, milestone, actor, reason, now, decision) {
  const open = (milestone.issues || []).filter((issue) =>
    ['open', 'in_progress'].includes(issue.status)
  );
  for (const issue of open) {
    await tx.issue.update({
      where: { id: issue.id },
      data: {
        status: 'closed',
        decision,
        decisionReason: reason,
        resolvedById: actor.id,
        resolvedAt: now,
      },
    });
    await writeHistory(tx, {
      entityType: 'issue',
      entityId: issue.id,
      from: issue.status,
      to: 'closed',
      actor,
      reason: `${decision}: ${reason}`,
    });
  }
  return open;
}

async function closeProjectIssues(tx, projectId, actor, reason, now, decision) {
  const open = await tx.issue.findMany({
    where: {
      projectId,
      milestoneId: null,
      status: { in: ['open', 'in_progress'] },
    },
  });
  for (const issue of open) {
    await tx.issue.update({
      where: { id: issue.id },
      data: {
        status: 'closed',
        decision,
        decisionReason: reason,
        resolvedById: actor.id,
        resolvedAt: now,
      },
    });
    await writeHistory(tx, {
      entityType: 'issue',
      entityId: issue.id,
      from: issue.status,
      to: 'closed',
      actor,
      reason: `${decision}: ${reason}`,
    });
  }
  return open;
}

export async function decideMilestone(actor, milestoneId, input) {
  await assertAdmin(actor);
  const data = milestoneDecisionSchema.parse(input || {});
  return prisma.$transaction(async (tx) => {
    const milestone = await applyApprovalDeadline(tx, await loadMilestone(tx, milestoneId));
    if (!['disputed', 'needs_staff_review'].includes(milestone.status)) {
      fail('Only a disputed or staff-review milestone can be decided', 409);
    }
    const funding = await fundingEntry(tx, milestoneId);
    if (!funding) fail('No recorded homeowner funding for this milestone', 409);
    const agreement = await acceptedAgreement(tx, milestone.projectId);
    const now = new Date();
    const provider = getPaymentProvider();
    const ledgerEntries = [];
    let nextStatus;
    let split = null;

    if (data.decision === 'approve') {
      if (!milestone.proofs.length) {
        fail('Cannot approve a milestone without proof', 409);
      }
      nextStatus = 'approved';
    } else if (data.decision === 'redo') {
      nextStatus = 'in_progress';
    } else {
      split = computeSettlement({
        fundedAmount: funding.amount,
        completedWorkValue: data.completedWorkValue,
        contractorFeeRate: agreement.contractorFeeRate,
      });
      nextStatus = split.status;
    }

    const claimed = await tx.milestone.updateMany({
      where: { id: milestoneId, status: { in: ['disputed', 'needs_staff_review'] } },
      data: {
        status: nextStatus,
        statusBeforeDispute: null,
        ...(data.decision === 'approve' ? { approvedAt: now } : {}),
        ...(data.decision === 'redo' ? { completionSubmittedAt: null } : {}),
        ...(split
          ? {
              settledAt: now,
              ...(nextStatus === 'released' ? { releasedAt: now } : {}),
            }
          : {}),
      },
    });
    if (!claimed.count) fail('This milestone is no longer awaiting a decision', 409);

    if (split) {
      if (split.contractorPayout > 0) {
        ledgerEntries.push(
          await provider.recordRelease(tx, {
            actor,
            projectId: milestone.projectId,
            milestoneId,
            amount: split.contractorPayout,
            reference: data.reference,
            note: data.note || data.reason,
          })
        );
      }
      if (split.fee > 0) {
        ledgerEntries.push(
          await provider.recordFee(tx, {
            actor,
            projectId: milestone.projectId,
            milestoneId,
            amount: split.fee,
            reference: data.reference,
            note: data.note || data.reason,
          })
        );
      }
      if (split.homeownerRefund > 0) {
        ledgerEntries.push(
          await provider.recordRefund(tx, {
            actor,
            projectId: milestone.projectId,
            milestoneId,
            amount: split.homeownerRefund,
            reference: data.reference,
            note: data.note || data.reason,
          })
        );
      }
    }

    const issues = await resolveMilestoneIssues(
      tx,
      milestone,
      actor,
      data.decision,
      data.reason,
      now
    );
    await writeHistory(tx, {
      entityType: 'milestone',
      entityId: milestoneId,
      from: milestone.status,
      to: nextStatus,
      actor,
      reason: `${data.decision}: ${data.reason}`,
    });
    await recordAudit(tx, {
      actor,
      action: 'milestone.decision',
      targetType: 'milestone',
      targetId: milestoneId,
      before: { status: milestone.status },
      after: {
        status: nextStatus,
        decision: data.decision,
        reason: data.reason,
        completedWorkValue: data.completedWorkValue ?? null,
        reference: data.reference,
        issueIds: issues.map((issue) => issue.id),
        measuredAgainstScopeAndPhotos: true,
        contractorFeeRate: money(agreement.contractorFeeRate),
      },
    });
    const admins = await adminRecipientIds(tx);
    await notifyUsers(tx, [...partyIds(milestone.project), ...admins], {
      type: 'milestone_decision',
      title: `Milestone decision: ${data.decision}`,
      body: `${milestone.title}: ${data.reason}`.slice(0, 500),
      entityType: 'milestone',
      entityId: milestoneId,
      category: 'issues',
      actorId: actor.id,
    });
    return {
      milestone: await loadMilestone(tx, milestoneId),
      ledgerEntries,
    };
  });
}

// ---------------------------------------------------------------------------
// Cancellation settlement
// ---------------------------------------------------------------------------

function settlementRowsFromInput({ projectMilestones, entries }) {
  const byId = new Map(projectMilestones.map((row) => [row.id, row]));
  const seen = new Set();
  const rows = entries.map((entry) => {
    if (seen.has(entry.milestoneId)) {
      fail('Each milestone can only appear once in a settlement', 400);
    }
    seen.add(entry.milestoneId);
    const milestone = byId.get(entry.milestoneId);
    if (!milestone) fail('Milestone not found in this project', 404);
    if (TERMINAL_MILESTONE_STATUSES.includes(milestone.status)) {
      fail(`Milestone "${milestone.title}" is already settled`, 409);
    }
    const funding = (milestone.ledgerEntries || []).find(
      (row) => row.type === 'homeowner_funding'
    );
    if (!funding) fail(`Milestone "${milestone.title}" has no homeowner funding`, 409);
    return {
      milestone,
      funding,
      completedWorkValue: money(entry.completedWorkValue),
    };
  });

  // Cancellation settles the whole project. Any funded, non-terminal milestone
  // left out would strand money after the project is cancelled.
  const missing = projectMilestones.filter(
    (milestone) =>
      !seen.has(milestone.id) &&
      !TERMINAL_MILESTONE_STATUSES.includes(milestone.status) &&
      (milestone.ledgerEntries || []).some((row) => row.type === 'homeowner_funding')
  );
  if (missing.length) {
    fail(
      `All funded milestones must be included in the settlement. Missing: ${missing
        .map((m) => m.title)
        .join(', ')}`,
      409
    );
  }
  return rows;
}

export async function previewCancellation(actor, projectId, input) {
  await assertAdmin(actor);
  const data = cancellationPreviewSchema.parse(input || {});
  return prisma.$transaction(async (tx) => {
    const project = await tx.project.findUnique({
      where: { id: projectId },
      include: {
        milestones: {
          include: { ledgerEntries: { orderBy: { createdAt: 'asc' } } },
          orderBy: { sequence: 'asc' },
        },
        agreements: { where: { status: 'accepted' }, orderBy: { version: 'desc' }, take: 1 },
      },
    });
    if (!project) fail('Project not found', 404);
    const agreement = project.agreements[0];
    if (!agreement) fail('No accepted agreement snapshot is available for this project', 409);
    const rows = settlementRowsFromInput({
      projectMilestones: project.milestones,
      entries: data.milestones,
    }).map(({ milestone, funding, completedWorkValue }) => {
      const split = computeSettlement({
        fundedAmount: funding.amount,
        completedWorkValue,
        contractorFeeRate: agreement.contractorFeeRate,
      });
      return {
        milestoneId: milestone.id,
        title: milestone.title,
        sequence: milestone.sequence,
        status: milestone.status,
        ...split,
      };
    });
    const totals = rows.reduce(
      (sum, row) => ({
        funded: money(sum.funded + row.funded),
        fee: money(sum.fee + row.fee),
        contractorPayout: money(sum.contractorPayout + row.contractorPayout),
        homeownerRefund: money(sum.homeownerRefund + row.homeownerRefund),
      }),
      { funded: 0, fee: 0, contractorPayout: 0, homeownerRefund: 0 }
    );
    return {
      projectId: project.id,
      contractorFeeRate: money(agreement.contractorFeeRate),
      rows,
      totals,
    };
  });
}

export async function settleCancellation(actor, projectId, input) {
  await assertAdmin(actor);
  const data = cancellationSettlementSchema.parse(input || {});
  return prisma.$transaction(async (tx) => {
    const project = await tx.project.findUnique({
      where: { id: projectId },
      include: {
        contractor: true,
        homeowner: true,
        milestones: {
          include: { ledgerEntries: { orderBy: { createdAt: 'asc' } }, issues: true },
          orderBy: { sequence: 'asc' },
        },
        agreements: { where: { status: 'accepted' }, orderBy: { version: 'desc' }, take: 1 },
      },
    });
    if (!project) fail('Project not found', 404);
    const agreement = project.agreements[0];
    if (!agreement) fail('No accepted agreement snapshot is available for this project', 409);
    const rows = settlementRowsFromInput({
      projectMilestones: project.milestones,
      entries: data.milestones,
    });
    const provider = getPaymentProvider();
    const now = new Date();
    const ledgerEntries = [];

    for (const { milestone, funding, completedWorkValue } of rows) {
      const split = computeSettlement({
        fundedAmount: funding.amount,
        completedWorkValue,
        contractorFeeRate: agreement.contractorFeeRate,
      });
      if (split.contractorPayout > 0) {
        ledgerEntries.push(
          await provider.recordRelease(tx, {
            actor,
            projectId,
            milestoneId: milestone.id,
            amount: split.contractorPayout,
            reference: data.reference,
            note: data.note || data.reason,
          })
        );
      }
      if (split.fee > 0) {
        ledgerEntries.push(
          await provider.recordFee(tx, {
            actor,
            projectId,
            milestoneId: milestone.id,
            amount: split.fee,
            reference: data.reference,
            note: data.note || data.reason,
          })
        );
      }
      if (split.homeownerRefund > 0) {
        ledgerEntries.push(
          await provider.recordRefund(tx, {
            actor,
            projectId,
            milestoneId: milestone.id,
            amount: split.homeownerRefund,
            reference: data.reference,
            note: data.note || data.reason,
          })
        );
      }
      const claimed = await tx.milestone.updateMany({
        where: { id: milestone.id, status: { notIn: TERMINAL_MILESTONE_STATUSES } },
        data: {
          status: split.status,
          settledAt: now,
          ...(split.status === 'released' ? { releasedAt: now } : {}),
        },
      });
      if (!claimed.count) {
        fail(`Milestone "${milestone.title}" is already settled`, 409);
      }
      await closeMilestoneIssues(
        tx,
        milestone,
        actor,
        data.note || data.reason,
        now,
        'cancellation_settlement'
      );
      await writeHistory(tx, {
        entityType: 'milestone',
        entityId: milestone.id,
        from: milestone.status,
        to: split.status,
        actor,
        reason: `Cancellation settlement: ${data.reason}`,
      });
      await recordAudit(tx, {
        actor,
        action: 'milestone.cancellation_settled',
        targetType: 'milestone',
        targetId: milestone.id,
        before: { status: milestone.status },
        after: {
          status: split.status,
          completedWorkValue: split.completed,
          fee: split.fee,
          contractorPayout: split.contractorPayout,
          homeownerRefund: split.homeownerRefund,
          reference: data.reference,
        },
      });
    }

    await closeProjectIssues(
      tx,
      projectId,
      actor,
      data.note || data.reason,
      now,
      'cancellation_settlement'
    );

    if (project.status !== 'cancelled') {
      await tx.project.update({ where: { id: projectId }, data: { status: 'cancelled' } });
      await writeHistory(tx, {
        entityType: 'project',
        entityId: projectId,
        from: project.status,
        to: 'cancelled',
        actor,
        reason: data.reason,
      });
    }
    await recordAudit(tx, {
      actor,
      action: 'project.cancellation_settled',
      targetType: 'project',
      targetId: projectId,
      before: { status: project.status },
      after: {
        status: 'cancelled',
        reason: data.reason,
        reference: data.reference,
        milestones: rows.map(({ milestone, completedWorkValue }) => ({
          milestoneId: milestone.id,
          completedWorkValue: money(completedWorkValue),
        })),
      },
    });
    await notifyUsers(tx, partyIds(project), {
      type: 'project_cancellation_settled',
      title: 'Project cancellation settled',
      body: `${data.reason}`.slice(0, 500),
      entityType: 'project',
      entityId: projectId,
      category: 'payments',
      actorId: actor.id,
    });
    return {
      projectId,
      rows: rows.map(({ milestone }) => milestone.id),
      ledgerEntries,
    };
  });
}

// ---------------------------------------------------------------------------
// Read models
// ---------------------------------------------------------------------------

export async function listPaymentQueues(actor) {
  await assertAdmin(actor);
  const projects = await prisma.project.findMany({
    include: {
      contractor: true,
      homeowner: true,
      agreements: { where: { status: 'accepted' }, orderBy: { version: 'desc' }, take: 1 },
      milestones: {
        include: {
          issues: {
            where: { status: { in: ['open', 'in_progress'] } },
            select: { id: true, title: true },
          },
        },
        orderBy: { sequence: 'asc' },
      },
    },
    orderBy: { updatedAt: 'desc' },
  });
  const changed = await applyProjectDeadlines(projects);

  const refreshed = changed
    ? await prisma.project.findMany({
        include: {
          contractor: true,
          homeowner: true,
          agreements: { where: { status: 'accepted' }, orderBy: { version: 'desc' }, take: 1 },
          milestones: {
            include: {
              issues: {
                where: { status: { in: ['open', 'in_progress'] } },
                select: { id: true, title: true },
              },
            },
            orderBy: { sequence: 'asc' },
          },
        },
        orderBy: { updatedAt: 'desc' },
      })
    : projects;

  const rows = [];
  for (const project of refreshed) {
    const feeRate = project.agreements[0]
      ? money(project.agreements[0].contractorFeeRate)
      : null;
    for (const milestone of project.milestones) {
      const base = {
        projectId: project.id,
        projectStatus: project.status,
        homeownerId: project.homeownerId,
        homeownerName: project.homeowner?.name || project.homeowner?.email || '',
        contractorId: project.contractorId,
        contractorName: project.contractor?.businessName || '',
        contractorFeeRate: feeRate,
        milestoneId: milestone.id,
        title: milestone.title,
        sequence: milestone.sequence,
        amount: money(milestone.amount),
        status: milestone.status,
        completionSubmittedAt: milestone.completionSubmittedAt,
        approvalDueAt: approvalDeadline(milestone.completionSubmittedAt),
        updatedAt: milestone.updatedAt,
        releaseHold: (milestone.issues || []).length > 0,
      };
      rows.push(base);
    }
  }

  const byStatus = (statuslist) =>
    rows
      .filter((row) => statuslist.includes(row.status))
      .sort((a, b) => new Date(a.updatedAt) - new Date(b.updatedAt));

  return {
    awaitingFunding: byStatus(['awaiting_payment']),
    needsStaffReview: byStatus(['needs_staff_review']),
    disputed: byStatus(['disputed']),
    releases: byStatus(['approved']).filter((row) => row.status === 'approved'),
    settlements: byStatus([
      'funded',
      'in_progress',
      'completed_pending_approval',
      'needs_staff_review',
      'disputed',
      'approved',
    ]),
  };
}

export async function listProjectLedger(actor, projectId, { allowAdmin = false } = {}) {
  await assertActiveActor(prisma, actor);
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { contractor: true },
  });
  if (!project) fail('Project not found', 404);
  const isAdmin = actor.role === 'admin' && allowAdmin;
  const isHomeowner = actor.role === 'homeowner' && project.homeownerId === actor.id;
  const isContractor =
    actor.role === 'contractor' && project.contractor?.userId === actor.id;
  if (!isAdmin && !isHomeowner && !isContractor) fail('Project not found', 404);

  const entries = await prisma.paymentLedgerEntry.findMany({
    where: { projectId },
    orderBy: { createdAt: 'asc' },
  });
  return entries;
}

function csvSafe(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

function statusAfterForMilestone(entries, upToIndex) {
  let sawFunding = false;
  let sawRelease = false;
  let sawRefund = false;
  for (let i = 0; i <= upToIndex; i += 1) {
    const type = entries[i]?.type;
    if (type === 'homeowner_funding') sawFunding = true;
    if (type === 'contractor_release') sawRelease = true;
    if (type === 'homeowner_refund') sawRefund = true;
  }
  if (sawRelease && sawRefund) return 'partially_settled';
  const last = entries[upToIndex]?.type;
  if (last === 'homeowner_refund') return 'refunded';
  if (last === 'contractor_release' || last === 'contractor_fee') return sawRefund ? 'partially_settled' : 'released';
  if (last === 'homeowner_funding') return 'funded';
  if (last === 'adjustment') {
    if (sawRelease && sawRefund) return 'partially_settled';
    if (sawRelease) return 'released';
    if (sawRefund) return 'refunded';
    if (sawFunding) return 'funded';
  }
  return 'awaiting_payment';
}

function withStatusAfter(entries) {
  const byMilestone = new Map();
  return entries.map((entry) => {
    const key = entry.milestoneId || `project:${entry.projectId}`;
    const list = byMilestone.get(key) || [];
    list.push(entry);
    byMilestone.set(key, list);
    return {
      ...entry,
      statusAfter: statusAfterForMilestone(list, list.length - 1),
    };
  });
}

function parseDateRange(value, endOfDay = false) {
  if (!value) return null;
  const text = String(value).trim();
  if (!text) return null;
  const date = new Date(endOfDay && /^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T23:59:59.999Z` : text);
  if (Number.isNaN(date.getTime())) fail('Invalid date filter', 400);
  return date;
}

export async function listAdminLedgerTimeline(actor, filters = {}) {
  await assertAdmin(actor);
  const projectId = String(filters.projectId || '').trim();
  const milestoneId = String(filters.milestoneId || '').trim();
  if (projectId && !z.string().uuid().safeParse(projectId).success) fail('Invalid id', 400);
  if (milestoneId && !z.string().uuid().safeParse(milestoneId).success) fail('Invalid id', 400);
  const from = parseDateRange(filters.from, false);
  const to = parseDateRange(filters.to, true);
  if (from && to && from > to) fail('Date range is invalid', 400);

  const where = {};
  if (projectId) where.projectId = projectId;
  if (milestoneId) where.milestoneId = milestoneId;
  if (from || to) where.createdAt = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };

  const entries = await prisma.paymentLedgerEntry.findMany({
    where,
    include: {
      recordedBy: { select: { id: true, name: true, email: true } },
      milestone: { select: { id: true, title: true, status: true } },
      project: { select: { id: true } },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return withStatusAfter(entries);
}

export function ledgerTimelineCsv(entries) {
  const header = ['projectId', 'milestoneId', 'eventType', 'amount', 'fee', 'reference', 'recordedBy', 'time'];
  const rows = entries.map((entry) => {
    const recordedBy = entry.recordedBy?.name || entry.recordedBy?.email || entry.recordedById || '';
    const fee = entry.type === 'contractor_fee' ? money(entry.amount) : '';
    return [
      entry.projectId,
      entry.milestoneId || '',
      entry.type,
      money(entry.amount),
      fee,
      entry.reference || '',
      recordedBy,
      entry.createdAt instanceof Date ? entry.createdAt.toISOString() : String(entry.createdAt || ''),
    ].map(csvSafe);
  });
  return [header, ...rows].map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(',')).join('\n');
}
