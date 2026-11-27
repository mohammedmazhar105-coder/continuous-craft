import { prisma } from '../db.js';
import { paymentSchema } from '../validation.js';

const HOMEOWNER_FEE_RATE = 0.05;
const CONTRACTOR_FEE_RATE = 0.10;

const money = (value) => Math.round(value * 100) / 100;

// Marking a milestone paid, recording the payment and creating both fee rows
// is one atomic operation. Payment status and milestone status are separate.
export async function recordStagePayment(input) {
  const { milestoneId, amount, upiRef } = paymentSchema.parse(input);

  return prisma.$transaction(async (tx) => {
    const milestone = await tx.milestone.findUnique({ where: { id: milestoneId } });
    if (!milestone) throw new Error('Milestone not found');
    if (milestone.status === 'paid') throw new Error('Milestone is already paid');

    const payment = await tx.payment.create({
      data: {
        milestoneId,
        amount,
        upiRef: upiRef.trim(),
        status: 'received',
        paidAt: new Date(),
      },
    });

    await tx.milestone.update({
      where: { id: milestoneId },
      data: { status: 'paid', paidAt: new Date() },
    });

    await tx.fee.createMany({
      data: [
        {
          paymentId: payment.id,
          payerRole: 'homeowner',
          rate: HOMEOWNER_FEE_RATE,
          amount: money(amount * HOMEOWNER_FEE_RATE),
        },
        {
          paymentId: payment.id,
          payerRole: 'contractor',
          rate: CONTRACTOR_FEE_RATE,
          amount: money(amount * CONTRACTOR_FEE_RATE),
        },
      ],
    });

    return tx.payment.findUnique({
      where: { id: payment.id },
      include: { fees: true, milestone: true },
    });
  });
}

// Corrections are append-only: the original fee is never updated or deleted.
export async function correctFee(feeId, { amount, reason, actor } = {}) {
  if (!Number.isFinite(amount) || amount < 0) throw new Error('A valid correction amount is required');
  if (!reason?.trim()) throw new Error('A correction reason is required');

  return prisma.$transaction(async (tx) => {
    const original = await tx.fee.findUnique({ where: { id: feeId } });
    if (!original) throw new Error('Fee not found');

    const correction = await tx.fee.create({
      data: {
        paymentId: original.paymentId,
        payerRole: original.payerRole,
        rate: original.rate,
        amount: money(amount),
        status: 'corrected',
        correctsId: original.id,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: actor?.id || null,
        action: 'fee.corrected',
        targetType: 'fee',
        targetId: correction.id,
        before: { amount: Number(original.amount), reason: '' },
        after: { amount: money(amount), correctsId: original.id, reason: reason.trim() },
      },
    });

    return correction;
  });
}
