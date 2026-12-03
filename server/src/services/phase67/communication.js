import { prisma } from '../../db.js';
import { fail } from '../workflow.js';
import { contractorIsPubliclyEligible } from '../approval.js';
import {
  assertActiveActor,
  findOwnProject,
  resolveContractorUser,
} from './access.js';
import {
  toSavedContractor,
  toThread,
  toThreadDetail,
} from '../../serializers.phase67.js';
import { notifyUsers } from './notifications.js';

const threadInclude = {
  homeowner: { select: { id: true, name: true, email: true } },
  contractor: { include: { contractorProfile: true } },
  messages: { orderBy: { createdAt: 'asc' } },
};

async function findOwnThread(client, actor, threadId) {
  await assertActiveActor(client, actor);
  const scope =
    actor.role === 'contractor'
      ? { contractorId: actor.id }
      : actor.role === 'homeowner'
        ? { homeownerId: actor.id }
        : null;
  if (!scope) fail('Message access required', 403);
  const thread = await client.messageThread.findFirst({
    where: { id: threadId, ...scope },
    include: threadInclude,
  });
  if (!thread) fail('Message thread not found', 404);
  return thread;
}

export async function listSavedContractors(actor) {
  await assertActiveActor(prisma, actor);
  const saved = await prisma.savedContractor.findMany({
    where: { homeownerId: actor.id },
    include: { contractor: true },
    orderBy: { createdAt: 'desc' },
  });
  return saved.map(toSavedContractor);
}

export async function saveContractor(actor, contractorId) {
  await assertActiveActor(prisma, actor);
  const contractor = await prisma.contractorProfile.findUnique({
    where: { id: contractorId },
  });
  if (!contractor || !contractorIsPubliclyEligible(contractor)) {
    fail('Contractor not found', 404);
  }

  const saved = await prisma.savedContractor.upsert({
    where: {
      homeownerId_contractorId: { homeownerId: actor.id, contractorId },
    },
    create: { homeownerId: actor.id, contractorId },
    update: {},
  });
  const row = await prisma.savedContractor.findUnique({
    where: { id: saved.id },
    include: { contractor: true },
  });
  return toSavedContractor(row);
}

export async function removeSavedContractor(actor, contractorId) {
  await assertActiveActor(prisma, actor);
  const result = await prisma.savedContractor.deleteMany({
    where: { homeownerId: actor.id, contractorId },
  });
  return { removed: result.count > 0 };
}

export async function listThreads(actor) {
  await assertActiveActor(prisma, actor);
  const where =
    actor.role === 'contractor'
      ? { contractorId: actor.id }
      : actor.role === 'homeowner'
        ? { homeownerId: actor.id }
        : null;
  if (!where) fail('Message access required', 403);
  const threads = await prisma.messageThread.findMany({
    where,
    include: threadInclude,
    orderBy: { updatedAt: 'desc' },
  });
  return threads.map((thread) => toThread(thread, actor.id));
}

export async function getThread(actor, threadId) {
  const thread = await findOwnThread(prisma, actor, threadId);
  return toThreadDetail(thread, actor.id);
}

export async function createThread(actor, input) {
  await assertActiveActor(prisma, actor);
  return prisma.$transaction(async (tx) => {
    const { profile, user } = await resolveContractorUser(tx, input.contractorId);
    if (!contractorIsPubliclyEligible(profile)) fail('Contractor not found', 404);

    let project = null;
    if (input.projectId) {
      project = await findOwnProject(tx, actor, input.projectId);
      if (project.contractorId !== profile.id) {
        fail('This project is not assigned to that contractor', 409);
      }
    }

    const thread = await tx.messageThread.create({
      data: {
        projectId: project?.id || null,
        homeownerId: actor.id,
        contractorId: user.id,
        subject: input.subject,
      },
    });
    const message = await tx.message.create({
      data: { threadId: thread.id, senderId: actor.id, body: input.body },
    });
    await notifyUsers(tx, [user.id], {
      type: 'message_received',
      title: 'New homeowner message',
      body: input.body.slice(0, 300),
      entityType: 'message_thread',
      entityId: thread.id,
      link: `/contractor/messages/${thread.id}`,
      actorId: actor.id,
    });
    return toThreadDetail(
      await tx.messageThread.findUnique({ where: { id: thread.id }, include: threadInclude }),
      actor.id
    );
  });
}

export async function replyToThread(actor, threadId, input) {
  return prisma.$transaction(async (tx) => {
    const thread = await findOwnThread(tx, actor, threadId);
    await tx.message.create({
      data: { threadId: thread.id, senderId: actor.id, body: input.body },
    });
    const fromContractor = actor.role === 'contractor';
    await notifyUsers(tx, [fromContractor ? thread.homeownerId : thread.contractorId], {
      type: 'message_received',
      title: fromContractor ? 'New contractor reply' : 'New homeowner reply',
      body: input.body.slice(0, 300),
      entityType: 'message_thread',
      entityId: thread.id,
      link: fromContractor
        ? `/homeowner/messages/${thread.id}`
        : `/contractor/messages/${thread.id}`,
      actorId: actor.id,
    });
    return toThreadDetail(
      await tx.messageThread.findUnique({ where: { id: thread.id }, include: threadInclude }),
      actor.id
    );
  });
}

export async function markThreadRead(actor, threadId) {
  return prisma.$transaction(async (tx) => {
    const thread = await findOwnThread(tx, actor, threadId);
    const result = await tx.message.updateMany({
      where: {
        threadId: thread.id,
        senderId: { not: actor.id },
        readAt: null,
      },
      data: { readAt: new Date() },
    });
    const updated = await tx.messageThread.findUnique({
      where: { id: thread.id },
      include: threadInclude,
    });
    return { thread: toThreadDetail(updated, actor.id), marked: result.count };
  });
}
