import crypto from 'node:crypto';
import { config } from '../../../src/config.js';
import { recordAudit } from '../../../src/services/audit.js';
import { fail } from '../../../src/services/workflow.js';
import { TEST_PROVIDER_ID } from '../../../src/services/paymentProvider.js';
import { assertPaiseMatch } from './amounts.js';

const money = (value) => Math.round(Number(value) * 100) / 100;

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
      provider: TEST_PROVIDER_ID,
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

function signatureOf(secret, payload) {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

function timingSafeHexEqual(expectedHex, actualHex) {
  if (typeof actualHex !== 'string' || !/^[0-9a-f]+$/i.test(actualHex)) return false;
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = Buffer.from(actualHex, 'hex');
  if (expected.length !== actual.length || expected.length === 0) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function clone(value) {
  return structuredClone(value);
}

export function createTestPaymentProvider({ store } = {}) {
  if (!store) throw new Error('Test payment store is required');

  async function mutate(fn) {
    return store.mutate(fn);
  }

  return {
    id: TEST_PROVIDER_ID,
    __testOnly: true,
    store,

    async createOrder({ actorId, projectId, milestoneId, amountPaise, idempotencyKey = '' }) {
      if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
        fail('A positive order amount is required', 400);
      }
      return mutate((state) => {
        if (idempotencyKey) {
          const existing = Object.values(state.orders).find(
            (order) =>
              order.actorId === actorId
              && order.milestoneId === milestoneId
              && order.idempotencyKey === idempotencyKey
          );
          if (existing) return clone(existing);
        }
        const order = {
          id: `order_${crypto.randomUUID()}`,
          actorId,
          projectId,
          milestoneId,
          amountPaise,
          idempotencyKey,
          status: 'created',
          paymentId: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        state.orders[order.id] = order;
        return clone(order);
      });
    },

    async getOrder(orderId) {
      const state = await store.load();
      const order = state.orders[orderId];
      if (!order) fail('Order not found', 404);
      return clone(order);
    },

    // Test-only cancellation preflight. A captured order whose milestone has no
    // homeowner_funding ledger row is real provider money that the application
    // has not recorded yet. Cancelling now would strand it.
    async assertNoUnrecordedCaptures(tx, projectId) {
      const state = await store.load();
      const captured = Object.values(state.orders).filter(
        (order) => order.projectId === projectId && order.status === 'captured'
      );
      if (!captured.length) return;

      const funded = await tx.paymentLedgerEntry.findMany({
        where: { projectId, type: 'homeowner_funding' },
        select: { milestoneId: true },
      });
      const fundedMilestones = new Set(funded.map((entry) => entry.milestoneId));
      const unrecorded = captured.filter((order) => !fundedMilestones.has(order.milestoneId));
      if (unrecorded.length) {
        fail(
          `Captured test payment for milestone ${unrecorded[0].milestoneId} has not been recorded. Process its webhook or reconcile before cancelling.`,
          409
        );
      }
    },

    async getPayment(paymentId) {
      const state = await store.load();
      const payment = state.payments[paymentId] || state.attempts[paymentId];
      return payment ? clone(payment) : null;
    },

    async getWebhookEvent(eventId) {
      const state = await store.load();
      const event = state.webhookEvents[eventId];
      return event ? clone(event) : null;
    },

    async recordWebhookEvent({ eventId, payloadHash, status, result = {} }) {
      return mutate((state) => {
        const event = {
          eventId,
          payloadHash,
          status,
          result: clone(result),
          recordedAt: new Date().toISOString(),
        };
        state.webhookEvents[eventId] = event;
        return clone(event);
      });
    },

    async authorize(orderId, { outcome = 'success' } = {}) {
      if (!['success', 'failure'].includes(outcome)) fail('Invalid authorization outcome', 400);
      return mutate((state) => {
        const order = state.orders[orderId];
        if (!order) fail('Order not found', 404);
        if (order.status === 'captured') fail('Order is already captured', 409);
        if (outcome === 'failure') {
          const attempt = {
            id: `pay_${crypto.randomUUID()}`,
            orderId,
            amountPaise: order.amountPaise,
            status: 'failed',
            reason: 'simulated authorization failure',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          state.attempts[attempt.id] = attempt;
          order.status = 'failed';
          order.latestPaymentId = attempt.id;
          order.updatedAt = new Date().toISOString();
          return { order: clone(order), payment: clone(attempt) };
        }
        const existing = Object.values(state.attempts).find(
          (attempt) => attempt.orderId === orderId && attempt.status === 'authorized'
        );
        if (existing) return { order: clone(order), payment: clone(existing) };
        const payment = {
          id: `pay_${crypto.randomUUID()}`,
          orderId,
          amountPaise: order.amountPaise,
          status: 'authorized',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        state.attempts[payment.id] = payment;
        order.status = 'authorized';
        order.latestPaymentId = payment.id;
        order.updatedAt = new Date().toISOString();
        return { order: clone(order), payment: clone(payment) };
      });
    },

    async capture(orderId, { amountPaise } = {}) {
      return mutate((state) => {
        const order = state.orders[orderId];
        if (!order) fail('Order not found', 404);
        if (order.status !== 'authorized') fail('Order is not authorized', 409);
        const payment = state.attempts[order.latestPaymentId];
        if (!payment || payment.status !== 'authorized') fail('Authorized payment not found', 409);
        assertPaiseMatch(
          amountPaise ?? order.amountPaise,
          order.amountPaise,
          'Capture amount must match the order amount'
        );
        payment.status = 'captured';
        payment.capturedAt = new Date().toISOString();
        payment.updatedAt = payment.capturedAt;
        order.status = 'captured';
        order.paymentId = payment.id;
        order.updatedAt = payment.capturedAt;
        state.payments[payment.id] = payment;
        return { order: clone(order), payment: clone(payment) };
      });
    },

    async failPayment(orderId, { reason = 'simulated failure' } = {}) {
      return mutate((state) => {
        const order = state.orders[orderId];
        if (!order) fail('Order not found', 404);
        if (order.status === 'captured') fail('Captured payments cannot be failed', 409);
        order.status = 'failed';
        order.failureReason = String(reason || '').slice(0, 200);
        order.updatedAt = new Date().toISOString();
        return clone(order);
      });
    },

    signPayment({ orderId, paymentId, amountPaise }) {
      const secret = config.testPaymentCheckoutSecret;
      if (!secret) throw new Error('TEST_PAYMENT_CHECKOUT_SECRET is not configured');
      const payload = `${orderId}|${paymentId}|${amountPaise}`;
      return signatureOf(secret, payload);
    },

    verifyPaymentSignature({ orderId, paymentId, amountPaise, signature }) {
      const secret = config.testPaymentCheckoutSecret;
      if (!secret) return false;
      const expected = signatureOf(secret, `${orderId}|${paymentId}|${amountPaise}`);
      return timingSafeHexEqual(expected, signature);
    },

    signWebhook(rawBody, timestamp = Math.floor(Date.now() / 1000)) {
      const secret = config.testPaymentWebhookSecret;
      if (!secret) throw new Error('TEST_PAYMENT_WEBHOOK_SECRET is not configured');
      const payload = `${timestamp}.${Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody)}`;
      return `t=${timestamp},v1=${signatureOf(secret, payload)}`;
    },

    verifyWebhook(rawBody, header, { now = Math.floor(Date.now() / 1000), maxAgeSeconds = 300 } = {}) {
      const secret = config.testPaymentWebhookSecret;
      if (!secret || typeof header !== 'string') return false;
      const parts = header.split(',').map((part) => part.trim());
      const timestamp = parts.find((part) => part.startsWith('t='))?.slice(2);
      const signature = parts.find((part) => part.startsWith('v1='))?.slice(3);
      if (!timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
      const age = Math.abs(now - Number(timestamp));
      if (age > maxAgeSeconds) return false;
      const payload = `${timestamp}.${Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody)}`;
      return timingSafeHexEqual(signatureOf(secret, payload), signature);
    },

    async recordFunding(tx, { actor, projectId, milestoneId, amount, reference, note }) {
      return writeEntry(tx, actor, { projectId, milestoneId, type: 'homeowner_funding', amount, reference, note }, 'payment.funding_recorded');
    },
    async recordRelease(tx, { actor, projectId, milestoneId, amount, reference, note }) {
      return writeEntry(tx, actor, { projectId, milestoneId, type: 'contractor_release', amount, reference, note }, 'payment.release_recorded');
    },
    async recordFee(tx, { actor, projectId, milestoneId, amount, reference, note }) {
      return writeEntry(tx, actor, { projectId, milestoneId, type: 'contractor_fee', amount, reference, note }, 'payment.fee_recorded');
    },
    async recordRefund(tx, { actor, projectId, milestoneId, amount, reference, note }) {
      return writeEntry(tx, actor, { projectId, milestoneId, type: 'homeowner_refund', amount, reference, note }, 'payment.refund_recorded');
    },
    async recordAdjustment(tx, { actor, projectId, milestoneId = null, amount, reference, note }) {
      return writeEntry(tx, actor, { projectId, milestoneId, type: 'adjustment', amount, reference, note }, 'payment.adjustment_recorded');
    },
  };
}
