import { prisma } from '../../db.js';
import { findPublicContractor } from '../../serializers.js';
import { fail } from '../workflow.js';
import { recordAudit } from '../audit.js';
import { assertActiveActor } from './access.js';
import { adminRecipientIds, notifyUsers } from './notifications.js';
import {
  toAdminReview,
  toHomeownerReview,
  toPublicContractorSummary,
  toPublicReview,
} from '../../serializers.phase67.js';

async function assertAdmin(client, actor) {
  const user = await assertActiveActor(client, actor);
  if (user.role !== 'admin') fail('Admin access required', 403);
  return user;
}

export async function eligibleReviewProjects(actor) {
  await assertActiveActor(prisma, actor);
  const projects = await prisma.project.findMany({
    where: {
      homeownerId: actor.id,
      status: 'completed',
      reviews: { none: { homeownerId: actor.id } },
    },
    include: { contractor: true },
    orderBy: { completedAt: 'desc' },
  });
  return projects.map((project) => ({
    id: project.id,
    status: project.status,
    completedAt: project.completedAt ? project.completedAt.toISOString() : null,
    contractor: toPublicContractorSummary(project.contractor),
  }));
}

export async function listReviews(actor) {
  await assertActiveActor(prisma, actor);
  const reviews = await prisma.review.findMany({
    where: { homeownerId: actor.id },
    orderBy: { createdAt: 'desc' },
  });
  return reviews.map(toHomeownerReview);
}

export async function createReview(actor, input) {
  return prisma.$transaction(async (tx) => {
    await assertActiveActor(tx, actor);
    const project = await tx.project.findFirst({
      where: { id: input.projectId, homeownerId: actor.id },
    });
    if (!project) fail('Project not found', 404);
    if (project.status !== 'completed') fail('Only completed projects can be reviewed', 409);

    const existing = await tx.review.findUnique({
      where: {
        projectId_homeownerId: { projectId: project.id, homeownerId: actor.id },
      },
    });
    if (existing) fail('A review already exists for this project', 409);

    const review = await tx.review.create({
      data: {
        projectId: project.id,
        contractorId: project.contractorId,
        homeownerId: actor.id,
        rating: input.rating,
        comment: input.comment,
        status: 'pending',
        submittedAt: new Date(),
      },
    });
    await recordAudit(tx, {
      actor,
      action: 'review.submitted',
      targetType: 'review',
      targetId: review.id,
      after: { projectId: project.id, status: 'pending', rating: input.rating },
    });
    await notifyUsers(tx, await adminRecipientIds(tx), {
      type: 'review_pending',
      title: 'Review awaiting moderation',
      body: `A ${input.rating}-star review was submitted for moderation.`,
      entityType: 'review',
      entityId: review.id,
      link: `/admin/reviews/${review.id}`,
    });
    return toHomeownerReview(review);
  });
}

export async function updateReview(actor, reviewId, input) {
  return prisma.$transaction(async (tx) => {
    await assertActiveActor(tx, actor);
    const review = await tx.review.findFirst({
      where: { id: reviewId, homeownerId: actor.id },
    });
    if (!review) fail('Review not found', 404);
    if (review.status === 'published') {
      fail('Published reviews are immutable', 409);
    }
    if (!['pending', 'rejected'].includes(review.status)) {
      fail('This review cannot be edited', 409);
    }

    const updated = await tx.review.update({
      where: { id: review.id },
      data: {
        rating: input.rating,
        comment: input.comment,
        status: 'pending',
        submittedAt: new Date(),
        moderationReason: '',
      },
    });
    await recordAudit(tx, {
      actor,
      action: 'review.resubmitted',
      targetType: 'review',
      targetId: review.id,
      before: { status: review.status, rating: review.rating },
      after: { status: 'pending', rating: input.rating },
    });
    await notifyUsers(tx, await adminRecipientIds(tx), {
      type: 'review_pending',
      title: 'Review awaiting moderation',
      body: `A revised ${input.rating}-star review was submitted for moderation.`,
      entityType: 'review',
      entityId: review.id,
      link: `/admin/reviews/${review.id}`,
    });
    return toHomeownerReview(updated);
  });
}

export async function publicReviews(contractorId) {
  const contractor = await findPublicContractor(contractorId);
  if (!contractor) fail('Contractor not found', 404);
  const reviews = await prisma.review.findMany({
    where: { contractorId, status: 'published' },
    orderBy: { moderatedAt: 'desc' },
  });
  const totalReviews = reviews.length;
  const averageRating = totalReviews
    ? Math.round((reviews.reduce((sum, review) => sum + review.rating, 0) / totalReviews) * 100) / 100
    : 0;
  return {
    reviews: reviews.map(toPublicReview),
    averageRating,
    totalReviews,
  };
}

export async function adminReviewQueue(actor, filters = {}) {
  await assertAdmin(prisma, actor);
  const reviews = await prisma.review.findMany({
    where: filters.status ? { status: filters.status } : {},
    include: {
      contractor: { select: { businessName: true } },
      homeowner: { select: { name: true } },
    },
    orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
  });
  return reviews.map(toAdminReview);
}

export async function moderateReview(actor, reviewId, input) {
  return prisma.$transaction(async (tx) => {
    await assertAdmin(tx, actor);
    const before = await tx.review.findUnique({
      where: { id: reviewId },
      include: {
        contractor: { select: { businessName: true } },
        homeowner: { select: { id: true, name: true } },
      },
    });
    if (!before) fail('Review not found', 404);
    if (before.status !== 'pending') fail('Only a pending review can be moderated', 409);

    const updated = await tx.review.update({
      where: { id: reviewId },
      data: {
        status: input.decision,
        moderatedAt: new Date(),
        moderatedById: actor.id,
        moderationReason: input.decision === 'rejected' ? input.reason : '',
      },
    });
    await recordAudit(tx, {
      actor,
      action: 'review.moderated',
      targetType: 'review',
      targetId: reviewId,
      before: { status: before.status, moderationReason: before.moderationReason },
      after: { status: updated.status, moderationReason: updated.moderationReason },
    });
    const published = input.decision === 'published';
    await notifyUsers(tx, [before.homeowner.id], {
      type: published ? 'review_published' : 'review_rejected',
      title: published ? 'Your review was published' : 'Your review needs changes',
      body: published
        ? `Your review of ${before.contractor.businessName} is now public.`
        : input.reason,
      entityType: 'review',
      entityId: reviewId,
      link: '/homeowner/reviews',
    });
    return toAdminReview({ ...updated, contractor: before.contractor, homeowner: before.homeowner });
  });
}
