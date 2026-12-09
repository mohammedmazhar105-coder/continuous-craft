import { prisma } from '../../db.js';
import {
  toAgreement,
  toHomeownerQuote,
  toIssue,
  toMilestone,
  toProject,
} from '../../serializers.js';
import {
  toActivity,
  toFeeExtended,
  toHomeownerReview,
  toPaymentExtended,
  toThread,
} from '../../serializers.phase67.js';
import { fail } from '../workflow.js';
import { assertActiveActor, findOwnProject } from './access.js';
import { unreadNotificationCount } from './notifications.js';
import { applyProjectDeadlines } from '../paymentFlow.js';

const quoteInclude = {
  brief: true,
  contractor: true,
  clarifications: { orderBy: { createdAt: 'desc' } },
  versions: { orderBy: { version: 'desc' } },
};

export async function homeownerDashboard(actor) {
  await assertActiveActor(prisma, actor);
  const now = new Date();
  const projectWhere = { homeownerId: actor.id };

  const [
    user,
    projects,
    submittedMilestones,
    activeIssues,
    awaitingQuotes,
    upcomingMilestones,
    upcomingCount,
    unreadNotifications,
    threadCount,
    unreadMessages,
  ] = await Promise.all([
    prisma.user.findUnique({
      where: { id: actor.id },
      select: { id: true, name: true, email: true, role: true, status: true, createdAt: true },
    }),
    prisma.project.findMany({
      where: projectWhere,
      include: {
        milestones: { include: { proofs: true }, orderBy: { sequence: 'asc' } },
        agreements: { where: { status: 'accepted' }, orderBy: { version: 'desc' }, take: 1 },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.milestone.findMany({
      where: { project: projectWhere, status: 'submitted' },
      orderBy: { updatedAt: 'desc' },
    }),
    prisma.issue.findMany({
      where: { project: projectWhere, status: { in: ['open', 'in_progress'] } },
      orderBy: { updatedAt: 'desc' },
    }),
    prisma.quote.findMany({
      where: {
        brief: { homeownerId: actor.id },
        approvalStatus: 'approved',
        approvedSnapshot: { not: null },
        homeownerDecision: 'undecided',
      },
      include: quoteInclude,
      orderBy: { submittedAt: 'desc' },
    }),
    prisma.milestone.findMany({
      where: {
        project: projectWhere,
        status: { in: ['pending', 'in_progress'] },
        OR: [{ dueDate: null }, { dueDate: { gte: now } }],
      },
      orderBy: [{ dueDate: 'asc' }, { sequence: 'asc' }],
      take: 12,
    }),
    prisma.milestone.count({
      where: {
        project: projectWhere,
        status: { in: ['pending', 'in_progress'] },
        OR: [{ dueDate: null }, { dueDate: { gte: now } }],
      },
    }),
    unreadNotificationCount(prisma, actor.id),
    prisma.messageThread.count({ where: { homeownerId: actor.id } }),
    prisma.message.count({
      where: {
        readAt: null,
        senderId: { not: actor.id },
        thread: { homeownerId: actor.id },
      },
    }),
  ]);

  const activeProjects = projects.filter((project) =>
    ['planning', 'active', 'paused'].includes(project.status)
  );
  const historyIds = [
    ...projects.map((project) => project.id),
    ...projects.flatMap((project) => project.milestones.map((milestone) => milestone.id)),
    ...projects.flatMap((project) => project.agreements.map((agreement) => agreement.id)),
    ...submittedMilestones.map((milestone) => milestone.id),
    ...activeIssues.map((issue) => issue.id),
  ];
  const recentActivity = await prisma.statusHistory.findMany({
    where: { entityId: { in: historyIds } },
    include: { actor: { select: { name: true, role: true, contractorProfile: { select: { businessName: true } } } } },
    orderBy: { changedAt: 'desc' },
    take: 12,
  });

  return {
    account: {
      id: user.id,
      name: user.name || null,
      email: user.email,
      role: user.role,
      status: user.status,
      createdAt: user.createdAt.toISOString(),
    },
    activeProjects: {
      count: activeProjects.length,
      items: activeProjects.map(toProject),
    },
    awaitingAction: {
      count: submittedMilestones.length + activeIssues.length,
      items: [
        ...submittedMilestones.map((milestone) => ({
          type: 'milestone_approval',
          id: milestone.id,
          projectId: milestone.projectId,
          title: milestone.title,
          status: milestone.status,
        })),
        ...activeIssues.map((issue) => ({
          type: 'issue',
          id: issue.id,
          projectId: issue.projectId,
          title: issue.title,
          status: issue.status,
        })),
      ],
    },
    quotesAwaitingDecision: {
      count: awaitingQuotes.length,
      items: awaitingQuotes.map(toHomeownerQuote),
    },
    upcomingMilestones: {
      count: upcomingCount,
      items: upcomingMilestones.map(toMilestone),
    },
    recentActivity: recentActivity.map(toActivity),
    unreadNotifications,
    support: {
      threads: threadCount,
      unreadMessages,
      note: 'Support is provided through in-app messages and internal notifications only.',
    },
  };
}

async function loadProjectDetail(client, projectId, viewerId) {
  let project = await client.project.findUnique({
    where: { id: projectId },
    include: {
      contractor: true,
      brief: { select: { phone: true } },
      homeowner: { select: { id: true, name: true, email: true, phone: true, role: true, status: true } },
      milestones: {
        include: {
          proofs: { orderBy: { createdAt: 'asc' } },
          payments: {
            include: { fees: true, confirmations: { orderBy: { createdAt: 'desc' } } },
            orderBy: { createdAt: 'desc' },
          },
        },
        orderBy: { sequence: 'asc' },
      },
      issues: {
        include: {
          raisedBy: { select: { id: true, name: true, email: true } },
          assignedAdmin: { select: { id: true, name: true, email: true } },
          resolvedBy: { select: { id: true, name: true, email: true } },
        },
        orderBy: { createdAt: 'desc' },
      },
      reviews: {
        include: { homeowner: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: 'desc' },
      },
      agreements: { where: { status: 'accepted' }, orderBy: { version: 'desc' }, take: 1 },
      threads: {
        include: {
          homeowner: { select: { id: true, name: true, email: true } },
          contractor: { include: { contractorProfile: true } },
          messages: { orderBy: { createdAt: 'asc' } },
        },
        orderBy: { updatedAt: 'desc' },
      },
    },
  });
  if (!project) fail('Project not found', 404);
  if (project.milestones.some((milestone) => milestone.status === 'completed_pending_approval')) {
    const changed = await applyProjectDeadlines([project]);
    if (changed) {
      project = await client.project.findUnique({
        where: { id: projectId },
        include: {
          contractor: true,
          brief: { select: { phone: true } },
          homeowner: { select: { id: true, name: true, email: true, phone: true, role: true, status: true } },
          milestones: {
            include: {
              proofs: { orderBy: { createdAt: 'asc' } },
              payments: {
                include: { fees: true, confirmations: { orderBy: { createdAt: 'desc' } } },
                orderBy: { createdAt: 'desc' },
              },
            },
            orderBy: { sequence: 'asc' },
          },
          issues: {
            include: {
              raisedBy: { select: { id: true, name: true, email: true } },
              assignedAdmin: { select: { id: true, name: true, email: true } },
              resolvedBy: { select: { id: true, name: true, email: true } },
            },
            orderBy: { createdAt: 'desc' },
          },
          reviews: {
            include: { homeowner: { select: { id: true, name: true, email: true } } },
            orderBy: { createdAt: 'desc' },
          },
          agreements: { where: { status: 'accepted' }, orderBy: { version: 'desc' }, take: 1 },
          threads: {
            include: {
              homeowner: { select: { id: true, name: true, email: true } },
              contractor: { include: { contractorProfile: true } },
              messages: { orderBy: { createdAt: 'asc' } },
            },
            orderBy: { updatedAt: 'desc' },
          },
        },
      });
    }
  }

  const showUpi = Boolean(viewerId && project.homeownerId === viewerId);
  // Admins may use click-to-chat from the project record. Homeowners and
  // contractors still only receive counterparty contact through an accepted
  // agreement, never from the project detail payload.
  const showAdminContacts = viewerId === null;
  const payments = [];
  const fees = [];
  for (const milestone of project.milestones) {
    for (const payment of milestone.payments) {
      const withContext = {
        ...payment,
        milestone: { ...milestone, project: { id: project.id } },
        project: { id: project.id },
      };
      payments.push(toPaymentExtended(withContext, { includeContractorUpi: showUpi }));
      for (const fee of payment.fees) {
        fees.push(
          toFeeExtended({
            ...fee,
            payment: withContext,
            project: { id: project.id },
          })
        );
      }
    }
  }

  const historyIds = [
    project.id,
    project.briefId,
    project.quoteId,
    ...project.milestones.map((milestone) => milestone.id),
    ...project.issues.map((issue) => issue.id),
    ...project.agreements.map((agreement) => agreement.id),
    ...project.reviews.map((review) => review.id),
  ];
  const history = await client.statusHistory.findMany({
    where: { entityId: { in: historyIds } },
    include: { actor: { select: { name: true, role: true, contractorProfile: { select: { businessName: true } } } } },
    orderBy: { changedAt: 'desc' },
    take: 200,
  });

  const accepted = project.agreements[0] || null;
  return {
    project: {
      ...toProject(project),
      contractor: {
        id: project.contractor.id,
        businessName: project.contractor.businessName,
        verificationLevel: Number(project.contractor.verificationLevel || 0),
        ...(showAdminContacts ? { phone: project.contractor.phone || '' } : {}),
        ...(showUpi ? { upiId: project.contractor.upiId || '' } : {}),
      },
      homeowner: {
        id: project.homeowner.id,
        name: project.homeowner.name || null,
        email: project.homeowner.email,
        ...(showAdminContacts
          ? { phone: project.brief?.phone || project.homeowner.phone || '' }
          : {}),
      },
    },
    agreement: accepted ? toAgreement(accepted) : null,
    milestones: project.milestones.map(toMilestone),
    history: history.map(toActivity),
    payments,
    fees,
    issues: project.issues.map(toIssue),
    reviews: project.reviews.map(toHomeownerReview),
    threads: project.threads.map((thread) => toThread(thread, viewerId)),
  };
}

export async function homeownerProjectDetail(actor, projectId) {
  await findOwnProject(prisma, actor, projectId);
  return loadProjectDetail(prisma, projectId, actor.id);
}

export async function adminProjectDetail(actor, projectId) {
  await assertActiveActor(prisma, actor);
  if (actor.role !== 'admin') fail('Admin access required', 403);
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true } });
  if (!project) fail('Project not found', 404);
  return loadProjectDetail(prisma, projectId, null);
}
