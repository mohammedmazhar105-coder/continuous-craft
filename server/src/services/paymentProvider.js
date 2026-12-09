// Payment provider boundary.
//
// The application never calls a gateway directly. It asks a provider to record
// a money event. The only implementation today is "manual": an administrator
// records a bank/UPI receipt, a release, or a refund with its reference. A real
// partner can be added later behind the same interface without changing the
// milestone rules in paymentFlow.js.
//
// Every provider method receives the Prisma transaction client `tx`, so the
// ledger row and the milestone status change commit or roll back together.

import { recordAudit } from './audit.js';
import { fail } from './workflow.js';

const number = (value) => Number(value);
const money = (value) => Math.round(number(value) * 100) / 100;

export const MANUAL_PROVIDER_ID = 'manual';

function referenceOf(value) {
  return String(value || '').trim();
}

function assertPositiveAmount(amount) {
  const value = money(amount);
  if (!Number.isFinite(value) || value <= 0) fail('A positive amount is required', 400);
  return value;
}

async function writeEntry(tx, actor, entry, auditAction) {
  const created = await tx.paymentLedgerEntry.create({
    data: {
      projectId: entry.projectId,
      milestoneId: entry.milestoneId || null,
      type: entry.type,
      amount: assertPositiveAmount(entry.amount),
      reference: referenceOf(entry.reference),
      note: String(entry.note || '').trim(),
      provider: MANUAL_PROVIDER_ID,
      recordedById: actor.id,
    },
  });
  await recordAudit(tx, {
    actor,
    action: auditAction,
    targetType: 'payment_ledger_entry',
    targetId: created.id,
    after: {
      projectId: created.projectId,
      milestoneId: created.milestoneId,
      type: created.type,
      amount: money(created.amount),
      reference: created.reference,
      provider: created.provider,
    },
  });
  return created;
}

export const manualProvider = {
  id: MANUAL_PROVIDER_ID,

  // Homeowner money received by Continuous Craft for one milestone.
  async recordFunding(tx, { actor, projectId, milestoneId, amount, reference, note }) {
    return writeEntry(
      tx,
      actor,
      { projectId, milestoneId, type: 'homeowner_funding', amount, reference, note },
      'payment.funding_recorded'
    );
  },

  // Money released by Continuous Craft to the contractor.
  async recordRelease(tx, { actor, projectId, milestoneId, amount, reference, note }) {
    return writeEntry(
      tx,
      actor,
      { projectId, milestoneId, type: 'contractor_release', amount, reference, note },
      'payment.release_recorded'
    );
  },

  // Contractor fee retained at release.
  async recordFee(tx, { actor, projectId, milestoneId, amount, reference, note }) {
    return writeEntry(
      tx,
      actor,
      { projectId, milestoneId, type: 'contractor_fee', amount, reference, note },
      'payment.fee_recorded'
    );
  },

  // Money refunded by Continuous Craft to the homeowner.
  async recordRefund(tx, { actor, projectId, milestoneId, amount, reference, note }) {
    return writeEntry(
      tx,
      actor,
      { projectId, milestoneId, type: 'homeowner_refund', amount, reference, note },
      'payment.refund_recorded'
    );
  },

  // Explicit compensating correction. Never edits an earlier row.
  async recordAdjustment(tx, { actor, projectId, milestoneId = null, amount, reference, note }) {
    return writeEntry(
      tx,
      actor,
      { projectId, milestoneId, type: 'adjustment', amount, reference, note },
      'payment.adjustment_recorded'
    );
  },
};

const providers = new Map([[MANUAL_PROVIDER_ID, manualProvider]]);

export function getPaymentProvider(id = MANUAL_PROVIDER_ID) {
  const provider = providers.get(id);
  if (!provider) fail(`Payment provider "${id}" is not available`, 400);
  return provider;
}
