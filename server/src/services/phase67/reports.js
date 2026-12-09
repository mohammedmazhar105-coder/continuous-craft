import { prisma } from '../../db.js';
import { dateRange, paginationMeta } from '../../validation.phase67.js';
import { fail } from '../workflow.js';
import { toUserSafe } from '../../serializers.phase67.js';

const money = (value) => Math.round(Number(value || 0) * 100) / 100;
const isoOrNull = (value) => (value ? new Date(value).toISOString() : null);

async function feeReport(range, paging = {}) {
  const fees = await prisma.fee.findMany({
    where: range,
    include: {
      payment: {
        include: {
          confirmations: true,
          milestone: {
            include: {
              project: {
                include: {
                  agreements: {
                    where: { status: 'accepted' },
                    orderBy: { version: 'desc' },
                    take: 1,
                  },
                },
              },
            },
          },
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  // Fee rows are append-only. The newest row per payment/payerRole is the
  // effective (possibly corrected) entry; older rows are not double counted.
  const effective = [];
  const latestByKey = new Map();
  for (const fee of fees) {
    const key = `${fee.paymentId}|${fee.payerRole}`;
    const previous = latestByKey.get(key);
    if (!previous || new Date(fee.createdAt) >= new Date(previous.createdAt)) {
      latestByKey.set(key, fee);
    }
  }
  for (const fee of latestByKey.values()) effective.push(fee);
  effective.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

  const rows = effective.map((fee) => {
    const payment = fee.payment;
    const agreement = payment.milestone?.project?.agreements?.[0] || null;
    const proposedRate = agreement
      ? Number(
          fee.payerRole === 'homeowner'
            ? agreement.homeownerFeeRate
            : agreement.contractorFeeRate
        )
      : 0;
    const proposedAmount = money(Number(payment.amount) * proposedRate);
    const recordedAmount = money(fee.amount);
    const confirmed =
      payment.status === 'received' && (payment.confirmations?.length || 0) > 0;
    return {
      feeId: fee.id,
      paymentId: payment.id,
      upiRef: payment.upiRef,
      payerRole: fee.payerRole,
      status: fee.status,
      correctsId: fee.correctsId || null,
      agreedFeeRate: proposedRate,
      proposedAmount,
      recordedRate: Number(fee.rate),
      recordedAmount,
      confirmed,
      confirmedCollectedAmount: confirmed ? recordedAmount : 0,
      unconfirmedRecordedAmount: confirmed ? 0 : recordedAmount,
      createdAt: isoOrNull(fee.createdAt),
    };
  });

  const sum = (key) => money(rows.reduce((total, row) => total + row[key], 0));
  const forRole = (role) => rows.filter((row) => row.payerRole === role);
  const byPayerRole = ['homeowner', 'contractor', 'admin'].map((payerRole) => {
    const group = forRole(payerRole);
    return {
      payerRole,
      proposedAmount: money(group.reduce((total, row) => total + row.proposedAmount, 0)),
      recordedAmount: money(group.reduce((total, row) => total + row.recordedAmount, 0)),
      confirmedCollectedAmount: money(
        group.reduce((total, row) => total + row.confirmedCollectedAmount, 0)
      ),
      unconfirmedRecordedAmount: money(
        group.reduce((total, row) => total + row.unconfirmedRecordedAmount, 0)
      ),
    };
  });

  const page = paging.page || 1;
  const limit = paging.limit || 50;
  const pageRows = rows.slice((page - 1) * limit, page * limit);
  return {
    report: 'fees',
    source: 'accepted agreement snapshots and append-only Fee rows',
    totals: {
      proposedAmount: sum('proposedAmount'),
      recordedAmount: sum('recordedAmount'),
      confirmedCollectedAmount: sum('confirmedCollectedAmount'),
      unconfirmedRecordedAmount: sum('unconfirmedRecordedAmount'),
    },
    byPayerRole,
    fees: pageRows,
    pagination: paginationMeta(page, limit, rows.length),
    note:
      'Proposed amounts come from accepted agreement snapshots. Recorded amounts are internal fee entries, not confirmed collections. Only recorded fees on received payments with a contractor confirmation count as confirmed collected amounts.',
  };
}

async function onboardingReport(range, paging = {}) {
  const page = paging.page || 1;
  const limit = paging.limit || 50;
  const [usersByRole, usersByStatus, contractorsByLevel, approvalsByStatus, recentTotal, recentUsers] =
    await Promise.all([
      prisma.user.groupBy({ by: ['role'], _count: { _all: true } }),
      prisma.user.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.contractorProfile.groupBy({ by: ['verificationLevel'], _count: { _all: true } }),
      prisma.contractorProfile.groupBy({ by: ['approvalStatus'], _count: { _all: true } }),
      prisma.user.count({ where: range }),
      prisma.user.findMany({
        where: range,
        select: { id: true, name: true, email: true, role: true, status: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
  return {
    report: 'onboarding',
    usersByRole,
    usersByStatus,
    contractorsByVerificationLevel: contractorsByLevel,
    contractorApprovalsByStatus: approvalsByStatus,
    recentUsers: recentUsers.map((user) => ({ ...user, createdAt: isoOrNull(user.createdAt) })),
    pagination: paginationMeta(page, limit, recentTotal),
  };
}

async function projectsReport(range, paging = {}) {
  const page = paging.page || 1;
  const limit = paging.limit || 50;
  const [total, byStatus, projects] = await Promise.all([
    prisma.project.count({ where: range }),
    prisma.project.groupBy({ by: ['status'], where: range, _count: { _all: true } }),
    prisma.project.findMany({
      where: range,
      select: {
        id: true,
        homeownerId: true,
        contractorId: true,
        status: true,
        createdAt: true,
        completedAt: true,
        _count: { select: { milestones: true, issues: true, reviews: true, threads: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return {
    report: 'projects',
    total,
    byStatus,
    projects: projects.map((project) => ({
      ...project,
      createdAt: isoOrNull(project.createdAt),
      completedAt: isoOrNull(project.completedAt),
    })),
    pagination: paginationMeta(page, limit, total),
  };
}

async function issuesReport(range, paging = {}) {
  const page = paging.page || 1;
  const limit = paging.limit || 50;
  const [total, byStatus, issues] = await Promise.all([
    prisma.issue.count({ where: range }),
    prisma.issue.groupBy({ by: ['status'], where: range, _count: { _all: true } }),
    prisma.issue.findMany({
      where: range,
      include: {
        project: { select: { id: true, homeownerId: true, contractorId: true } },
        assignedAdmin: { select: { id: true, email: true } },
        resolvedBy: { select: { id: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return {
    report: 'issues',
    total,
    byStatus,
    issues: issues.map((issue) => ({
      id: issue.id,
      projectId: issue.projectId,
      milestoneId: issue.milestoneId,
      title: issue.title,
      status: issue.status,
      decision: issue.decision || '',
      decisionReason: issue.decisionReason || '',
      assignedAdminEmail: issue.assignedAdmin?.email || null,
      resolvedByEmail: issue.resolvedBy?.email || null,
      createdAt: isoOrNull(issue.createdAt),
    })),
    pagination: paginationMeta(page, limit, total),
  };
}

async function paymentsReport(range, paging = {}) {
  const page = paging.page || 1;
  const limit = paging.limit || 50;
  const [total, byStatus, received, confirmations, payments] = await Promise.all([
    prisma.payment.count({ where: range }),
    prisma.payment.groupBy({ by: ['status'], where: range, _count: { _all: true } }),
    prisma.payment.aggregate({ where: { ...range, status: 'received' }, _sum: { amount: true } }),
    prisma.paymentConfirmation.count({
      where: { payment: range },
    }),
    prisma.payment.findMany({
      where: range,
      include: {
        milestone: { include: { project: { select: { id: true, homeownerId: true, contractorId: true } } } },
        confirmations: true,
      },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return {
    report: 'payments',
    total,
    byStatus,
    receivedAmount: money(received._sum.amount),
    contractorConfirmations: confirmations,
    payments: payments.map((payment) => ({
      id: payment.id,
      projectId: payment.milestone?.project?.id || null,
      milestoneId: payment.milestoneId,
      amount: money(payment.amount),
      upiRef: payment.upiRef,
      status: payment.status,
      confirmationCount: payment.confirmations.length,
      paidAt: isoOrNull(payment.paidAt),
      createdAt: isoOrNull(payment.createdAt),
    })),
    pagination: paginationMeta(page, limit, total),
    note: 'Payment records are references to recorded money events. Money received is recorded by admin; nothing is settled automatically.',
  };
}

async function usersReport(range, paging = {}) {
  const page = paging.page || 1;
  const limit = paging.limit || 50;
  const [total, byRole, byStatus, users] = await Promise.all([
    prisma.user.count({ where: range }),
    prisma.user.groupBy({ by: ['role'], where: range, _count: { _all: true } }),
    prisma.user.groupBy({ by: ['status'], where: range, _count: { _all: true } }),
    prisma.user.findMany({
      where: range,
      include: {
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
      },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return {
    report: 'users',
    total,
    byRole,
    byStatus,
    users: users.map(toUserSafe),
    pagination: paginationMeta(page, limit, total),
  };
}

async function bottlenecksReport(range) {
  const [
    openIssues,
    submittedMilestones,
    pausedProjects,
    unconfirmedReceivedPayments,
    pendingReviews,
    pendingContractorApprovals,
    oldestSubmitted,
  ] = await Promise.all([
    prisma.issue.count({ where: { status: { in: ['open', 'in_progress'] }, ...range } }),
    prisma.milestone.count({ where: { status: 'submitted', ...range } }),
    prisma.project.count({ where: { status: 'paused', ...range } }),
    prisma.payment.count({
      where: { status: 'received', confirmations: { none: {} }, ...range },
    }),
    prisma.review.count({ where: { status: 'pending', ...range } }),
    prisma.contractorProfile.count({ where: { approvalStatus: 'pending', ...range } }),
    prisma.milestone.findFirst({
      where: { status: 'submitted', ...range },
      orderBy: { updatedAt: 'asc' },
      select: { id: true, projectId: true, title: true, updatedAt: true },
    }),
  ]);
  return {
    report: 'bottlenecks',
    openIssues,
    submittedMilestones,
    pausedProjects,
    unconfirmedReceivedPayments,
    pendingReviews,
    pendingContractorApprovals,
    oldestSubmittedMilestone: oldestSubmitted
      ? {
          id: oldestSubmitted.id,
          projectId: oldestSubmitted.projectId,
          title: oldestSubmitted.title,
          updatedAt: isoOrNull(oldestSubmitted.updatedAt),
        }
      : null,
  };
}

export async function buildReport(report, range = {}) {
  const where = dateRange(range.from, range.to);
  const paging = { page: range.page || 1, limit: range.limit || 50 };
  switch (report) {
    case 'fees':
      return feeReport(where, paging);
    case 'onboarding':
      return onboardingReport(where, paging);
    case 'projects':
      return projectsReport(where, paging);
    case 'issues':
      return issuesReport(where, paging);
    case 'payments':
      return paymentsReport(where, paging);
    case 'users':
      return usersReport(where, paging);
    case 'bottlenecks':
      return bottlenecksReport(where);
    default:
      return fail('Unknown report', 400);
  }
}
