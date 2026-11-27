import { prisma } from '../../db.js';
import { fail } from '../workflow.js';

// Shared authorization helpers for the Phase 6/7 routers. Every service still
// checks ownership from the database; the router role guard is not sufficient.

export async function assertActiveActor(client, actor) {
  if (!actor?.id) fail('Authentication required', 401);
  const user = await client.user.findUnique({ where: { id: actor.id } });
  if (!user) fail('Invalid or expired session', 401);
  if (user.status !== 'active') fail('Account is not active', 403);
  return user;
}

export async function findOwnProject(client, actor, projectId) {
  await assertActiveActor(client, actor);
  const project = await client.project.findFirst({
    where: { id: projectId, homeownerId: actor.id },
  });
  if (!project) fail('Project not found', 404);
  return project;
}

export async function findContractorProfileForUser(client, userId) {
  return client.contractorProfile.findUnique({ where: { userId } });
}

/**
 * UI-supplied contractor identifiers are public ContractorProfile ids. Resolve
 * them to the linked active User before storing MessageThread.contractorId.
 */
export async function resolveContractorUser(client, contractorProfileId) {
  const profile = await client.contractorProfile.findUnique({
    where: { id: contractorProfileId },
  });
  if (!profile) fail('Contractor not found', 404);
  if (!profile.userId) fail('This contractor has no linked account', 409);
  const user = await client.user.findUnique({ where: { id: profile.userId } });
  if (!user || user.status !== 'active') fail('This contractor is not available', 409);
  return { profile, user };
}

export function activeIssueWhere(projectId, milestoneId) {
  return {
    projectId,
    status: { in: ['open', 'in_progress'] },
    OR: [{ milestoneId: milestoneId || null }, { milestoneId: null }],
  };
}

export async function assertNoActiveIssue(client, projectId, milestoneId, action) {
  const blocking = await client.issue.findFirst({
    where: activeIssueWhere(projectId, milestoneId),
    orderBy: { createdAt: 'asc' },
    select: { id: true, title: true },
  });
  if (blocking) {
    fail(
      `An open issue must be resolved before this ${action}. Issue: ${blocking.title}`,
      409
    );
  }
}

export async function contractorUserIdsForAdmins(client = prisma) {
  const admins = await client.user.findMany({
    where: { role: 'admin', status: 'active' },
    select: { id: true },
  });
  return admins.map((admin) => admin.id);
}
