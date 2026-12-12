import { prisma } from '../db.js';
import {
  feeCorrectionSchema,
  issueCreateSchema,
  issueResolutionSchema,
  milestoneActionSchema,
  milestoneProofUploadSchema,
  projectStatusSchema,
} from '../validation.js';
import { recordAudit } from './audit.js';
import { writeHistory } from './approval.js';
import { fail, findContractorProfile } from './workflow.js';
import { assertNoActiveIssue } from './phase67/access.js';
import { adminRecipientIds, notifyUsers } from './phase67/notifications.js';
import { applyApprovalDeadline, applyProjectDeadlines } from './paymentFlow.js';
import { getPaymentProvider } from './paymentProvider.js';
import { TERMINAL_MILESTONE_STATUSES } from './paymentConfig.js';
import { saveUploadAndCommit } from './upload.js';

const projectInclude = {
  contractor: true,
  homeowner: true,
  milestones: { include: { proofs: { orderBy: { createdAt: 'asc' } } }, orderBy: { sequence: 'asc' } },
  issues: { orderBy: { createdAt: 'desc' } },
  agreements: { where: { status: 'accepted' }, orderBy: { version: 'desc' }, take: 1 },
};

const milestoneInclude = {
  project: { include: { contractor: true, homeowner: true } },
  proofs: { orderBy: { createdAt: 'asc' } },
};

const issueInclude = {
  project: { include: { contractor: true, homeowner: true } },
  milestone: true,
  raisedBy: true,
};

const number = (value) => Number(value);
const money = (value) => Math.round(number(value) * 100) / 100;

async function assertActiveActor(client, actor) {
  if (!actor?.id) fail('Authentication required', 401);
  const user = await client.user.findUnique({ where: { id: actor.id } });
  if (!user || user.status !== 'active') fail('Account is not active', 403);
  return user;
}

function partyFor(actor, project) {
  if (actor.role === 'admin') return { isAdmin: true, isHomeowner: false, isContractor: false };
  return {
    isAdmin: false,
    isHomeowner: actor.role === 'homeowner' && project.homeownerId === actor.id,
    isContractor: actor.role === 'contractor' && project.contractor?.userId === actor.id,
  };
}

function assertParty(actor, project, { allowAdmin = false } = {}) {
  const party = partyFor(actor, project);
  const allowed = allowAdmin ? party.isAdmin : false;
  if (!allowed && !party.isHomeowner && !party.isContractor) fail('Project not found', 404);
  return party;
}

async function assertRole(actor, role) {
  await assertActiveActor(prisma, actor);
  if (actor.role !== role) fail(`${role} access required`, 403);
}

async function findProject(projectId) {
  const project = await prisma.project.findUnique({ where: { id: projectId }, include: projectInclude });
  if (!project) fail('Project not found', 404);
  return project;
}

async function findMilestone(milestoneId) {
  const milestone = await prisma.milestone.findUnique({ where: { id: milestoneId }, include: milestoneInclude });
  if (!milestone) fail('Milestone not found', 404);
  return milestone;
}

async function findIssue(issueId) {
  const issue = await prisma.issue.findUnique({ where: { id: issueId }, include: issueInclude });
  if (!issue) fail('Issue not found', 404);
  return issue;
}

export async function listProjectsFor(actor, { allowAdmin = false } = {}) {
  await assertActiveActor(prisma, actor);
  let where;
  if (allowAdmin && actor.role === 'admin') {
    where = {};
  } else if (actor.role === 'homeowner') {
    where = { homeownerId: actor.id };
  } else if (actor.role === 'contractor') {
    const profile = await findContractorProfile(actor.id);
    if (!profile) return [];
    where = { contractorId: profile.id };
  } else {
    fail('Project not found', 404);
  }
  const projects = await prisma.project.findMany({
    where,
    include: projectInclude,
    orderBy: { createdAt: 'desc' },
  });
  if (!projects.length) return projects;
  const changed = await applyProjectDeadlines(projects);
  if (!changed) return projects;
  return prisma.project.findMany({
    where,
    include: projectInclude,
    orderBy: { createdAt: 'desc' },
  });
}

export async function getProjectFor(actor, projectId, { allowAdmin = false } = {}) {
  await assertActiveActor(prisma, actor);
  const project = await findProject(projectId);
  assertParty(actor, project, { allowAdmin });
  const changed = await applyProjectDeadlines([project]);
  return changed ? findProject(projectId) : project;
}

export async function updateProjectStatus(actor, projectId, input) {
  await assertRole(actor, 'admin');
  const data = projectStatusSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    if (data.status === 'cancelled') {
      // Serialize cancellation with the test-provider capture path. The capture
      // route takes the same project row lock, so a capture cannot slip in
      // between the checks below and the status update. Non-cancellation status
      // changes keep their previous locking behaviour.
      const locked = await tx.$queryRaw`
        SELECT "id" FROM "projects" WHERE "id" = ${projectId} FOR UPDATE
      `;
      if (!locked.length) fail('Project not found', 404);
    }
    const project = await tx.project.findUnique({ where: { id: projectId } });
    if (!project) fail('Project not found', 404);
    if (project.status === data.status) fail('Project is already in this status', 409);

    if (data.status === 'cancelled') {
      const unsettledFunded = await tx.milestone.findFirst({
        where: {
          projectId,
          status: { notIn: TERMINAL_MILESTONE_STATUSES },
          ledgerEntries: { some: { type: 'homeowner_funding' } },
        },
        select: { title: true },
      });
      if (unsettledFunded) {
        fail(
          `Cannot cancel this project directly while funded milestones are not settled ("${unsettledFunded.title}"). Use the cancellation settlement panel to record release/refund before cancelling.`,
          409
        );
      }

      // Test-only late-capture guard. The manual provider has no such method, so
      // production behaviour is unchanged. A captured test payment with no
      // funding ledger row would otherwise be stranded when the project is
      // cancelled and its webhook arrives later.
      const provider = getPaymentProvider();
      if (typeof provider.assertNoUnrecordedCaptures === 'function') {
        await provider.assertNoUnrecordedCaptures(tx, projectId);
      }
    }

    if (data.status === 'completed') {
      const unfinished = await tx.milestone.findFirst({
        where: { projectId, status: { notIn: TERMINAL_MILESTONE_STATUSES } },
        select: { title: true, status: true },
      });
      if (unfinished) {
        fail(
          `Cannot mark this project completed while milestone "${unfinished.title}" is still ${String(unfinished.status).replaceAll('_', ' ')}.`,
          409
        );
      }
    }

    const update = { status: data.status };
    if (data.status === 'active' && !project.startedAt) update.startedAt = new Date();
    if (data.status === 'completed') update.completedAt = new Date();

    const updated = await tx.project.update({ where: { id: projectId }, data: update });
    await writeHistory(tx, {
      entityType: 'project',
      entityId: projectId,
      from: project.status,
      to: data.status,
      actor,
      reason: data.reason,
    });
    await recordAudit(tx, {
      actor,
      action: 'project.status_changed',
      targetType: 'project',
      targetId: projectId,
      before: { status: project.status },
      after: { status: data.status, reason: data.reason },
    });
    return tx.project.findUnique({ where: { id: projectId }, include: projectInclude });
  });
}

export async function startMilestone(actor, milestoneId, input) {
  await assertRole(actor, 'contractor');
  const { reason } = milestoneActionSchema.parse(input || {});
  return prisma.$transaction(async (tx) => {
    const milestone = await tx.milestone.findUnique({ where: { id: milestoneId }, include: milestoneInclude });
    if (!milestone) fail('Milestone not found', 404);
    assertParty(actor, milestone.project);

    // Company-collected flow: work starts only after admin confirms funding.
    if (milestone.status !== 'funded' || !milestone.fundedAt) {
      if (milestone.status === 'awaiting_payment') {
        fail('This milestone must be funded (paid to Continuous Craft) before work can start', 409);
      }
      fail('Only a funded milestone can be started', 409);
    }
    if (milestone.project.status !== 'active') {
      fail('Milestones can only be started while the project is active', 409);
    }
    const unfinishedEarlier = await tx.milestone.count({
      where: {
        projectId: milestone.projectId,
        sequence: { lt: milestone.sequence },
        status: { notIn: [...TERMINAL_MILESTONE_STATUSES, 'approved', 'paid'] },
      },
    });
    if (unfinishedEarlier > 0) {
      fail('All earlier milestones must be settled before starting this milestone', 409);
    }

    await tx.milestone.update({ where: { id: milestoneId }, data: { status: 'in_progress' } });
    await writeHistory(tx, {
      entityType: 'milestone',
      entityId: milestoneId,
      from: milestone.status,
      to: 'in_progress',
      actor,
      reason,
    });
    await recordAudit(tx, {
      actor,
      action: 'milestone.started',
      targetType: 'milestone',
      targetId: milestoneId,
      before: { status: milestone.status, flow: 'company_collected' },
      after: { status: 'in_progress' },
    });
    return tx.milestone.findUnique({ where: { id: milestoneId }, include: milestoneInclude });
  });
}

export async function submitMilestone(actor, milestoneId, input) {
  await assertRole(actor, 'contractor');
  const { reason } = milestoneActionSchema.parse(input || {});
  return prisma.$transaction(async (tx) => {
    const milestone = await tx.milestone.findUnique({ where: { id: milestoneId }, include: milestoneInclude });
    if (!milestone) fail('Milestone not found', 404);
    assertParty(actor, milestone.project);
    if (milestone.status !== 'in_progress') fail('Only an in-progress milestone can be submitted', 409);
    if (!milestone.proofs.length) fail('Upload stage proof before submitting', 409);

    // Company-collected flow: completion starts a 3-day homeowner approval window.
    if (!milestone.fundedAt) fail('This milestone must be funded (paid to Continuous Craft) before work can be submitted', 409);
    const nextStatus = 'completed_pending_approval';
    const now = new Date();
    await tx.milestone.update({
      where: { id: milestoneId },
      data: { status: nextStatus, completionSubmittedAt: now },
    });
    await writeHistory(tx, {
      entityType: 'milestone',
      entityId: milestoneId,
      from: milestone.status,
      to: nextStatus,
      actor,
      reason,
    });
    await recordAudit(tx, {
      actor,
      action: 'milestone.submitted',
      targetType: 'milestone',
      targetId: milestoneId,
      before: { status: milestone.status },
      after: { status: nextStatus, completionSubmittedAt: now.toISOString() },
    });
    await notifyUsers(tx, [milestone.project.homeownerId], {
      type: 'milestone_submitted',
      title: 'Milestone awaiting approval',
      body: `${milestone.title} was submitted for your review.`,
      entityType: 'milestone',
      entityId: milestoneId,
      category: 'milestones',
      actorId: actor.id,
    });
    return tx.milestone.findUnique({ where: { id: milestoneId }, include: milestoneInclude });
  });
}

export async function submitMilestoneProof(actor, milestoneId, file, input) {
  await assertRole(actor, 'contractor');
  const { caption } = milestoneProofUploadSchema.parse(input || {});
  const milestone = await findMilestone(milestoneId);
  assertParty(actor, milestone.project);
  if (!['in_progress', 'submitted', 'completed_pending_approval'].includes(milestone.status)) {
    fail('Proof can only be added while work is in progress or awaiting approval', 409);
  }

  return saveUploadAndCommit(file, { isPrivate: true }, (saved) =>
    prisma.$transaction(async (tx) => {
      const proof = await tx.milestoneProof.create({
        data: {
          milestoneId,
          uploadedById: actor.id,
          storagePath: saved.storagePath,
          mimeType: saved.mimeType,
          size: saved.size,
          caption,
        },
      });
      await recordAudit(tx, {
        actor,
        action: 'milestone.proof_uploaded',
        targetType: 'milestone_proof',
        targetId: proof.id,
        after: { milestoneId, mimeType: saved.mimeType, size: saved.size },
      });
      return proof;
    })
  );
}

export async function approveMilestone(actor, milestoneId, input) {
  await assertRole(actor, 'homeowner');
  const { reason } = milestoneActionSchema.parse(input || {});
  return prisma.$transaction(async (tx) => {
    const milestone = await applyApprovalDeadline(
      tx,
      await tx.milestone.findUnique({ where: { id: milestoneId }, include: milestoneInclude })
    );
    if (!milestone) fail('Milestone not found', 404);
    assertParty(actor, milestone.project);
    if (['disputed', 'needs_staff_review'].includes(milestone.status)) {
      fail('This milestone is frozen pending staff review', 409);
    }
    if (!['submitted', 'completed_pending_approval'].includes(milestone.status)) {
      fail('Only a submitted milestone can be approved', 409);
    }
    if (!milestone.fundedAt) {
      fail('This milestone cannot be approved because funding was not recorded', 409);
    }
    if (!milestone.proofs.length) fail('Cannot approve a milestone without proof', 409);
    await assertNoActiveIssue(tx, milestone.project.id, milestoneId, 'approval');

    const approvedAt = new Date();
    const claimed = await tx.milestone.updateMany({
      where: {
        id: milestoneId,
        status: { in: ['submitted', 'completed_pending_approval'] },
      },
      data: { status: 'approved', approvedAt },
    });
    if (!claimed.count) {
      fail('This milestone changed while it was being approved', 409);
    }
    await writeHistory(tx, {
      entityType: 'milestone',
      entityId: milestoneId,
      from: milestone.status,
      to: 'approved',
      actor,
      reason,
    });
    await recordAudit(tx, {
      actor,
      action: 'milestone.approved',
      targetType: 'milestone',
      targetId: milestoneId,
      before: { status: milestone.status },
      after: { status: 'approved', reason },
    });
    return tx.milestone.findUnique({ where: { id: milestoneId }, include: milestoneInclude });
  });
}

export async function proofForParty(actor, milestoneId, proofId) {
  await assertActiveActor(prisma, actor);
  const milestone = await findMilestone(milestoneId);
  assertParty(actor, milestone.project, { allowAdmin: true });
  const proof = await prisma.milestoneProof.findFirst({
    where: { id: proofId, milestoneId },
  });
  if (!proof) fail('Proof not found', 404);
  return proof;
}

export async function raiseIssue(actor, projectId, input) {
  await assertActiveActor(prisma, actor);
  if (!['homeowner', 'contractor'].includes(actor.role)) fail('Issue access required', 403);
  const data = issueCreateSchema.parse(input);
  const project = await findProject(projectId);
  assertParty(actor, project);

  return prisma.$transaction(async (tx) => {
    let milestone = null;
    if (data.milestoneId) {
      milestone = await tx.milestone.findFirst({
        where: { id: data.milestoneId, projectId },
      });
      if (!milestone) fail('Milestone not found', 404);
    }
    const issue = await tx.issue.create({
      data: {
        projectId,
        milestoneId: data.milestoneId || null,
        raisedById: actor.id,
        title: data.title,
        description: data.description,
      },
    });
    await writeHistory(tx, {
      entityType: 'issue',
      entityId: issue.id,
      from: null,
      to: 'open',
      actor,
      reason: data.description,
    });
    await recordAudit(tx, {
      actor,
      action: 'issue.raised',
      targetType: 'issue',
      targetId: issue.id,
      after: { projectId, milestoneId: data.milestoneId || null, title: data.title },
    });

    // Company-collected flow: raising an issue freezes the affected milestone
    // and remembers its state so an admin decision can restore it.
    const freezeStatuses = [
      'funded',
      'in_progress',
      'completed_pending_approval',
      'needs_staff_review',
      'approved',
    ];
    if (milestone && freezeStatuses.includes(milestone.status)) {
      await tx.milestone.update({
        where: { id: milestone.id },
        data: { status: 'disputed', statusBeforeDispute: milestone.status },
      });
      await writeHistory(tx, {
        entityType: 'milestone',
        entityId: milestone.id,
        from: milestone.status,
        to: 'disputed',
        actor,
        reason: `Issue raised: ${data.title}`,
      });
      await recordAudit(tx, {
        actor,
        action: 'milestone.disputed',
        targetType: 'milestone',
        targetId: milestone.id,
        before: { status: milestone.status },
        after: { status: 'disputed', issueId: issue.id },
      });
    }

    const counterparty =
      actor.role === 'homeowner' ? project.contractor?.userId : project.homeownerId;
    await notifyUsers(
      tx,
      [counterparty, ...(await adminRecipientIds(tx))],
      {
        type: 'issue_raised',
        title: `Issue raised: ${data.title}`,
        body: data.description.slice(0, 300),
        entityType: 'issue',
        entityId: issue.id,
        category: 'issues',
        actorId: actor.id,
      }
    );
    return tx.issue.findUnique({ where: { id: issue.id }, include: issueInclude });
  });
}

export async function listIssuesFor(actor) {
  await assertActiveActor(prisma, actor);
  let where;
  if (actor.role === 'admin') {
    where = {};
  } else if (actor.role === 'homeowner') {
    where = { project: { homeownerId: actor.id } };
  } else if (actor.role === 'contractor') {
    const profile = await findContractorProfile(actor.id);
    if (!profile) return [];
    where = { project: { contractorId: profile.id } };
  } else {
    fail('Issue not found', 404);
  }
  return prisma.issue.findMany({ where, include: issueInclude, orderBy: { createdAt: 'desc' } });
}

export async function restoreMilestoneAfterIssue(
  tx,
  issue,
  issueStatus,
  actor,
  reason
) {
  if (!issue.milestoneId) return null;
  const milestone =
    issue.milestone ||
    (await tx.milestone.findUnique({ where: { id: issue.milestoneId } }));
  if (!milestone || milestone.status !== 'disputed') return null;

  let status = 'in_progress';
  if (issueStatus !== 'in_progress') {
    status =
      milestone.statusBeforeDispute ||
      (milestone.completionSubmittedAt ? 'completed_pending_approval' : 'in_progress');
    if (status === 'disputed') status = 'in_progress';
  }

  const now = new Date();
  await tx.milestone.update({
    where: { id: milestone.id },
    data: {
      status,
      statusBeforeDispute: null,
      ...(status === 'in_progress' ? { completionSubmittedAt: null } : {}),
    },
  });
  await writeHistory(tx, {
    entityType: 'milestone',
    entityId: milestone.id,
    from: 'disputed',
    to: status,
    actor,
    reason: `Issue ${issueStatus}: ${reason}`,
  });
  await recordAudit(tx, {
    actor,
    action: 'milestone.dispute_restored',
    targetType: 'milestone',
    targetId: milestone.id,
    before: { status: 'disputed', statusBeforeDispute: milestone.statusBeforeDispute || null },
    after: { status, issueStatus },
  });
  return status;
}

export async function resolveIssue(actor, issueId, input) {
  await assertRole(actor, 'admin');
  const data = issueResolutionSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const issue = await tx.issue.findUnique({ where: { id: issueId }, include: issueInclude });
    if (!issue) fail('Issue not found', 404);
    if (issue.status === data.status) fail('Issue is already in this status', 409);

    const resolved = ['resolved', 'closed'].includes(data.status);
    const updated = await tx.issue.update({
      where: { id: issueId },
      data: {
        status: data.status,
        resolution: data.resolution,
        resolvedById: resolved ? actor.id : null,
        resolvedAt: resolved ? new Date() : null,
      },
    });
    await restoreMilestoneAfterIssue(tx, issue, data.status, actor, data.resolution);
    const action = data.status === 'resolved' ? 'issue.resolved' : data.status === 'closed' ? 'issue.closed' : 'issue.status_changed';
    await writeHistory(tx, {
      entityType: 'issue',
      entityId: issueId,
      from: issue.status,
      to: data.status,
      actor,
      reason: data.resolution,
    });
    await recordAudit(tx, {
      actor,
      action,
      targetType: 'issue',
      targetId: issueId,
      before: { status: issue.status },
      after: { status: data.status, resolution: data.resolution },
    });
    await notifyUsers(
      tx,
      [issue.project.homeownerId, issue.project.contractor?.userId],
      {
        type: 'issue_resolved',
        title: 'Issue status updated',
        body: `${issue.title}: ${data.status}. ${data.resolution}`,
        entityType: 'issue',
        entityId: issueId,
        category: 'issues',
        actorId: actor.id,
      }
    );
    return tx.issue.findUnique({ where: { id: issueId }, include: issueInclude });
  });
}

export async function correctFee(actor, feeId, input) {
  await assertRole(actor, 'admin');
  const data = feeCorrectionSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const original = await tx.fee.findUnique({ where: { id: feeId } });
    if (!original) fail('Fee not found', 404);

    const corrected = await tx.fee.create({
      data: {
        paymentId: original.paymentId,
        payerRole: original.payerRole,
        rate: original.rate,
        amount: money(data.amount),
        status: 'corrected',
        correctsId: original.id,
      },
    });
    await recordAudit(tx, {
      actor,
      action: 'fee.corrected',
      targetType: 'fee',
      targetId: corrected.id,
      before: { amount: money(original.amount), status: original.status },
      after: { amount: money(corrected.amount), status: 'corrected', reason: data.reason },
    });
    return corrected;
  });
}
