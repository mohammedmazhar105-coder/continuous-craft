import { prisma, prismaErrors } from '../../db.js';
import { fail } from '../workflow.js';
import { recordAudit } from '../audit.js';
import { assertActiveActor, findContractorProfileForUser } from './access.js';
import { paymentConfirmationSchema } from '../../validation.phase67.js';
import {
  toConfirmation,
  toFeeExtended,
  toPaymentExtended,
} from '../../serializers.phase67.js';

const paymentInclude = {
  milestone: { include: { project: { include: { contractor: true } } } },
  fees: true,
  confirmations: { orderBy: { createdAt: 'desc' } },
};

async function paymentRows(client, where) {
  return client.payment.findMany({
    where,
    include: paymentInclude,
    orderBy: { createdAt: 'desc' },
  });
}

export async function homeownerPayments(actor) {
  await assertActiveActor(prisma, actor);
  return (await paymentRows(prisma, {
    milestone: { project: { homeownerId: actor.id } },
  })).map((row) => toPaymentExtended(row, { includeContractorUpi: true }));
}

export async function contractorPayments(actor) {
  await assertActiveActor(prisma, actor);
  const profile = await findContractorProfileForUser(prisma, actor.id);
  if (!profile) fail('No contractor profile is linked to this account', 404);
  return (await paymentRows(prisma, {
    milestone: { project: { contractorId: profile.id } },
  })).map(toPaymentExtended);
}

export async function homeownerFees(actor) {
  await assertActiveActor(prisma, actor);
  const fees = await prisma.fee.findMany({
    where: { payment: { milestone: { project: { homeownerId: actor.id } } } },
    include: {
      payment: {
        include: {
          milestone: { include: { project: true } },
          confirmations: { orderBy: { createdAt: 'desc' } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
  return fees.map(toFeeExtended);
}

export async function adminPayments(filters = {}) {
  const where = {};
  if (filters.upiRef) where.upiRef = { contains: filters.upiRef, mode: 'insensitive' };
  if (filters.status) where.status = filters.status;
  return (await paymentRows(prisma, where)).map(toPaymentExtended);
}

// Contractor acknowledgement of a homeowner-recorded direct UPI reference.
// This never updates Payment or Fee, and never moves money.
export async function confirmPayment(actor, paymentId, input) {
  await assertActiveActor(prisma, actor);
  const { note } = paymentConfirmationSchema.parse(input || {});
  const profile = await findContractorProfileForUser(prisma, actor.id);
  if (!profile) fail('No contractor profile is linked to this account', 404);

  return prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: { id: paymentId },
      include: { milestone: { include: { project: { include: { contractor: true } } } } },
    });
    if (!payment) fail('Payment not found', 404);
    if (payment.milestone.project.contractorId !== profile.id) {
      fail('Payment not found', 404);
    }

    const key = { paymentId_contractorId: { paymentId, contractorId: actor.id } };
    const existing = await tx.paymentConfirmation.findUnique({ where: key });
    if (existing) return { confirmation: toConfirmation(existing), created: false };

    let confirmation;
    try {
      confirmation = await tx.paymentConfirmation.create({
        data: { paymentId, contractorId: actor.id, note },
      });
    } catch (error) {
      if (error instanceof prismaErrors.PrismaClientKnownRequestError && error.code === 'P2002') {
        const raced = await tx.paymentConfirmation.findUnique({ where: key });
        if (raced) return { confirmation: toConfirmation(raced), created: false };
      }
      throw error;
    }

    await recordAudit(tx, {
      actor,
      action: 'payment.confirmed',
      targetType: 'payment_confirmation',
      targetId: confirmation.id,
      before: null,
      after: { paymentId, contractorId: actor.id, note, movesMoney: false },
    });
    return { confirmation: toConfirmation(confirmation), created: true };
  });
}
