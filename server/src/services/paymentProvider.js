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

import { config } from '../config.js';
import { recordAudit } from './audit.js';
import { fail } from './workflow.js';

const number = (value) => Number(value);
const money = (value) => Math.round(number(value) * 100) / 100;

export const MANUAL_PROVIDER_ID = 'manual';
export const TEST_PROVIDER_ID = 'test';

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
      provider: entry.provider || MANUAL_PROVIDER_ID,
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
      { projectId, milestoneId, type: 'homeowner_funding', amount, reference, note, provider: MANUAL_PROVIDER_ID },
      'payment.funding_recorded'
    );
  },

  // Money released by Continuous Craft to the contractor.
  async recordRelease(tx, { actor, projectId, milestoneId, amount, reference, note }) {
    return writeEntry(
      tx,
      actor,
      { projectId, milestoneId, type: 'contractor_release', amount, reference, note, provider: MANUAL_PROVIDER_ID },
      'payment.release_recorded'
    );
  },

  // Contractor fee retained at release.
  async recordFee(tx, { actor, projectId, milestoneId, amount, reference, note }) {
    return writeEntry(
      tx,
      actor,
      { projectId, milestoneId, type: 'contractor_fee', amount, reference, note, provider: MANUAL_PROVIDER_ID },
      'payment.fee_recorded'
    );
  },

  // Money refunded by Continuous Craft to the homeowner.
  async recordRefund(tx, { actor, projectId, milestoneId, amount, reference, note }) {
    return writeEntry(
      tx,
      actor,
      { projectId, milestoneId, type: 'homeowner_refund', amount, reference, note, provider: MANUAL_PROVIDER_ID },
      'payment.refund_recorded'
    );
  },

  // Explicit compensating correction. Never edits an earlier row.
  async recordAdjustment(tx, { actor, projectId, milestoneId = null, amount, reference, note }) {
    return writeEntry(
      tx,
      actor,
      { projectId, milestoneId, type: 'adjustment', amount, reference, note, provider: MANUAL_PROVIDER_ID },
      'payment.adjustment_recorded'
    );
  },
};

const providers = new Map([[MANUAL_PROVIDER_ID, manualProvider]]);
let activeProviderId = MANUAL_PROVIDER_ID;
let activeProviderExplicit = false;

export function resetPaymentProvidersForTests() {
  if (config.isProduction) fail('Test payment controls are not available in production', 403);
  providers.clear();
  providers.set(MANUAL_PROVIDER_ID, manualProvider);
  activeProviderId = MANUAL_PROVIDER_ID;
  activeProviderExplicit = false;
}

export function registerPaymentProvider(provider, { testOnly = false } = {}) {
  if (!provider || typeof provider !== 'object' || !provider.id) {
    fail('Payment provider is invalid', 500);
  }
  if (testOnly && config.isProduction) {
    fail('Test payment providers are not available in production', 403);
  }
  if (providers.has(provider.id) && provider.id !== MANUAL_PROVIDER_ID) {
    fail(`Payment provider "${provider.id}" is already registered`, 500);
  }
  const wrapped = testOnly && provider.id !== MANUAL_PROVIDER_ID
    ? { ...provider, __testOnly: true }
    : provider;
  providers.set(provider.id, wrapped);
  return wrapped;
}

export function setActivePaymentProvider(id = MANUAL_PROVIDER_ID) {
  const provider = providers.get(id);
  if (!provider) fail(`Payment provider "${id}" is not available`, 400);
  if (provider.__testOnly && (config.isProduction || !config.testPaymentsEnabled)) {
    // Fail closed: test providers cannot be selected silently and never in prod.
    fail(`Payment provider "${id}" is not available`, 400);
  }
  activeProviderId = id;
  activeProviderExplicit = true;
  return provider;
}

function resolveActiveProviderId() {
  if (activeProviderExplicit) return activeProviderId;
  if (config.paymentProvider && config.paymentProvider !== MANUAL_PROVIDER_ID) {
    // Keep default manual unless the env selects a registered, allowed provider.
    // Unknown or disallowed IDs fail closed with no fallback.
    return config.paymentProvider;
  }
  return MANUAL_PROVIDER_ID;
}

export function getPaymentProvider(id = resolveActiveProviderId()) {
  const provider = providers.get(id);
  if (!provider) fail(`Payment provider "${id}" is not available`, 400);
  if (provider.__testOnly && (config.isProduction || !config.testPaymentsEnabled)) {
    fail(`Payment provider "${id}" is not available`, 400);
  }
  return provider;
}

export function activePaymentProviderId() {
  return resolveActiveProviderId();
}
