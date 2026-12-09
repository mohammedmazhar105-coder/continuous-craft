import { prisma } from '../../db.js';
import { fail } from '../workflow.js';
import { assertActiveActor, findContractorProfileForUser } from './access.js';
import { toFeeExtended, toPaymentExtended } from '../../serializers.phase67.js';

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

// Legacy direct-UPI contractor confirmation retired: company-collected flow uses admin-recorded ledger entries.
