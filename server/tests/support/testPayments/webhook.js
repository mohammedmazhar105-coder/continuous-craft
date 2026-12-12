// Test-only provider webhook receiver.
//
// This route is mounted only by the test harness through createApp's
// `testPaymentWebhook` hook. Production builds never pass that hook, and
// createApp throws if it is passed while config.isProduction is true.
//
// Money safety does not depend on the JSON store. The one allowed funding row
// per milestone is protected by the database unique partial index
// `payment_ledger_one_funding_per_milestone`, and fundMilestone() claims the
// milestone status inside a transaction. Concurrent duplicate deliveries race on
// that database constraint; the loser then proves it is the same money movement
// from the deterministic reference on the winning ledger row. The JSON store is
// only a fast-path event cache and an order/payment read model.

import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { prisma } from '../../../src/db.js';
import { fundMilestone } from '../../../src/services/paymentFlow.js';
import {
  activePaymentProviderId,
  TEST_PROVIDER_ID,
} from '../../../src/services/paymentProvider.js';
import { fail } from '../../../src/services/workflow.js';
import { moneyToPaise, paiseToMoney } from './amounts.js';
import { parseTestFundingReference, testFundingReference } from './references.js';

const SUPPORTED_EVENTS = new Map([
  ['payment.captured', 'captured'],
  ['payment.authorized', 'authorized'],
  ['payment.failed', 'failed'],
]);

const isUuid = (value) => z.string().uuid().safeParse(value).success;

function route(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function objectOf(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${name} is invalid`, 400);
  }
  return value;
}

function textOf(value, name, max = 200) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    fail(`${name} is invalid`, 400);
  }
  return value.trim();
}

function validateEvent(event) {
  objectOf(event, 'Webhook event');
  const id = textOf(event.id, 'Event id');
  const type = textOf(event.type, 'Event type');
  const expectedStatus = SUPPORTED_EVENTS.get(type);
  if (!expectedStatus) fail('Unsupported webhook event type', 400);
  if (event.createdAt !== undefined && Number.isNaN(Date.parse(event.createdAt))) {
    fail('Event createdAt is invalid', 400);
  }

  const data = objectOf(event.data, 'Event data');
  const orderId = textOf(data.orderId, 'Order id');
  const paymentId = textOf(data.paymentId, 'Payment id');
  if (!isUuid(data.milestoneId)) fail('Milestone id is invalid', 400);
  if (!isUuid(data.projectId)) fail('Project id is invalid', 400);
  if (!Number.isSafeInteger(data.amountPaise) || data.amountPaise <= 0) {
    fail('Webhook amount must be a positive integer in paise', 400);
  }
  if (data.currency !== 'INR') fail('Webhook currency must be INR', 400);
  if (data.status !== expectedStatus) {
    fail('Webhook payment status does not match the event type', 400);
  }

  return {
    id,
    type,
    expectedStatus,
    data: {
      orderId,
      paymentId,
      milestoneId: data.milestoneId,
      projectId: data.projectId,
      amountPaise: data.amountPaise,
      currency: data.currency,
      status: data.status,
    },
  };
}

async function validateProviderRecords(provider, event) {
  const { data } = event;
  const order = await provider.getOrder(data.orderId);
  if (order.projectId !== data.projectId) {
    fail('Webhook project does not match the order', 409);
  }
  if (order.milestoneId !== data.milestoneId) {
    fail('Webhook milestone does not match the order', 409);
  }
  if (order.amountPaise !== data.amountPaise) {
    fail('Webhook amount does not match the order', 400);
  }

  const payment = await provider.getPayment(data.paymentId);
  if (!payment) fail('Payment not found', 404);
  if (payment.orderId !== order.id) {
    fail('Webhook payment does not match the order', 409);
  }
  if (payment.amountPaise !== order.amountPaise) {
    fail('Payment amount does not match the order', 400);
  }
  if (payment.status !== event.expectedStatus) {
    if (event.type === 'payment.captured') {
      fail('Only a captured payment can fund a milestone', 409);
    }
    fail('Webhook payment status does not match the provider record', 409);
  }
  if (event.type === 'payment.captured') {
    if (order.status !== 'captured' || order.paymentId !== payment.id) {
      fail('Only a captured payment can fund a milestone', 409);
    }
  }

  const milestone = await prisma.milestone.findUnique({ where: { id: data.milestoneId } });
  if (!milestone) fail('Milestone not found', 404);
  if (milestone.projectId !== data.projectId) {
    fail('Milestone does not belong to the webhook project', 409);
  }
  if (moneyToPaise(milestone.amount.toString()) !== data.amountPaise) {
    fail('Webhook amount does not match the milestone', 400);
  }
  return { order, payment, milestone };
}

async function resolveAdminActor(adminId) {
  if (!adminId) fail('Test payment operator is not configured', 503);
  const user = await prisma.user.findUnique({ where: { id: adminId } });
  // Never fabricate an admin identity: the operator must be an existing active
  // admin, and fundMilestone() re-checks that actor inside its transaction.
  if (!user || user.role !== 'admin' || user.status !== 'active') {
    fail('Test payment operator is not an active admin', 503);
  }
  return user;
}

export function mountTestPaymentWebhook(app, { provider, adminId } = {}) {
  if (!provider || provider.id !== TEST_PROVIDER_ID) {
    throw new Error('Test payment webhook requires the test payment provider');
  }

  app.post(
    '/api/test-payments/webhooks',
    express.raw({ type: '*/*', limit: '1mb' }),
    route(async (req, res) => {
      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
      if (!rawBody.length) fail('Webhook body is required', 400);

      // Exact raw bytes, constant-time comparison inside verifyWebhook().
      if (!provider.verifyWebhook(rawBody, req.get('x-testpay-signature'))) {
        fail('Invalid webhook signature', 401);
      }

      let parsed;
      try {
        parsed = JSON.parse(rawBody.toString('utf8'));
      } catch {
        fail('Webhook body must be valid JSON', 400);
      }
      const event = validateEvent(parsed);
      const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');

      // Fast path only. A stale or missing cache is still safe because the
      // database funding row below remains the authority.
      const recorded = await provider.getWebhookEvent(event.id);
      if (recorded) {
        if (recorded.payloadHash !== payloadHash) {
          fail('Event id was already used with a different payload', 409);
        }
        return res.status(200).json({
          status: recorded.status === 'ignored' ? 'ignored' : 'duplicate',
          milestoneId: recorded.result?.milestoneId || null,
          ledgerEntryId: recorded.result?.ledgerEntryId || null,
        });
      }

      const { order, payment, milestone } = await validateProviderRecords(provider, event);

      if (event.type !== 'payment.captured') {
        // authorized/failed events never fund anything.
        await provider.recordWebhookEvent({
          eventId: event.id,
          payloadHash,
          status: 'ignored',
          result: { milestoneId: milestone.id },
        });
        return res.status(200).json({
          status: 'ignored',
          type: event.type,
          milestoneId: milestone.id,
        });
      }

      if (activePaymentProviderId() !== TEST_PROVIDER_ID) {
        fail('Test payment provider is not active', 503);
      }

      const priorEvent = await prisma.paymentLedgerEntry.findFirst({
        where: {
          type: 'homeowner_funding',
          reference: { contains: `event=${event.id}` },
        },
        select: { id: true, milestoneId: true },
      });
      if (priorEvent && priorEvent.milestoneId !== milestone.id) {
        fail('Event id was already used for another milestone', 409);
      }

      const actor = await resolveAdminActor(adminId);
      const reference = testFundingReference({
        orderId: order.id,
        paymentId: payment.id,
        eventId: event.id,
      });

      try {
        const result = await fundMilestone(actor, milestone.id, {
          amount: paiseToMoney(event.data.amountPaise),
          reference,
          note: `TestPay ${event.type}`,
        });
        await provider.recordWebhookEvent({
          eventId: event.id,
          payloadHash,
          status: 'processed',
          result: { milestoneId: milestone.id, ledgerEntryId: result.ledgerEntry.id },
        });
        return res.status(201).json({
          status: 'processed',
          milestoneId: milestone.id,
          ledgerEntryId: result.ledgerEntry.id,
        });
      } catch (error) {
        // A concurrent or later duplicate made fundMilestone fail. If the
        // winning ledger row is the same order+payment, this delivery is
        // idempotent; otherwise it is a real conflict.
        const existing = await prisma.paymentLedgerEntry.findFirst({
          where: { milestoneId: milestone.id, type: 'homeowner_funding' },
          select: { id: true, reference: true },
        });
        if (existing) {
          const parsedReference = parseTestFundingReference(existing.reference);
          if (
            parsedReference
            && parsedReference.orderId === order.id
            && parsedReference.paymentId === payment.id
          ) {
            await provider.recordWebhookEvent({
              eventId: event.id,
              payloadHash,
              status: 'duplicate',
              result: { milestoneId: milestone.id, ledgerEntryId: existing.id },
            });
            return res.status(200).json({
              status: 'duplicate',
              milestoneId: milestone.id,
              ledgerEntryId: existing.id,
            });
          }
          fail('Milestone is already funded by a different payment', 409);
        }
        throw error;
      }
    })
  );
}
