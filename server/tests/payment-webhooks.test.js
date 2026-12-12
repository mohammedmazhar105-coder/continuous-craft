import test, { afterEach, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import { prisma } from '../src/db.js';
import { resetDb } from './helpers.js';
import { paymentFixture } from './paymentFixtures.js';
import {
  cleanupTestPaymentProvider,
  createTestPaymentApp,
  setupTestPaymentProvider,
} from './support/testPayments/fixtures.js';

let ctx;
let app;
let fixture;
let adminId;
let label;

beforeEach(async () => {
  await resetDb();
  label = `stage3-${Date.now()}-${crypto.randomUUID()}`;
  fixture = await paymentFixture({ prefix: label });
  ctx = await setupTestPaymentProvider({ label });
  adminId = fixture.admin.user.id;
  app = createTestPaymentApp({ provider: ctx.provider, store: ctx.store, adminId });
});

afterEach(async () => {
  await cleanupTestPaymentProvider(ctx);
});

function eventId() {
  return `evt_${crypto.randomUUID()}`;
}

function buildEvent({
  type = 'payment.captured',
  order,
  payment,
  milestone,
  amountPaise = order.amountPaise,
  currency = 'INR',
  status,
  id = eventId(),
}) {
  const defaultStatus =
    type === 'payment.captured'
      ? 'captured'
      : type === 'payment.authorized'
        ? 'authorized'
        : 'failed';
  return {
    id,
    type,
    createdAt: new Date().toISOString(),
    data: {
      orderId: order.id,
      paymentId: payment.id,
      amountPaise,
      currency,
      milestoneId: milestone.id,
      projectId: milestone.projectId,
      status: status || defaultStatus,
    },
  };
}

function bodyOf(event) {
  return JSON.stringify(event);
}

async function postWebhook(targetApp, provider, event, options = {}) {
  const rawBody = options.body || bodyOf(event);
  const signature =
    options.signature
    || provider.signWebhook(rawBody, options.timestamp);
  const req = request(targetApp)
    .post('/api/test-payments/webhooks')
    .set('Content-Type', 'application/json');
  if (options.header !== false) {
    req.set('X-TestPay-Signature', options.signature ?? signature);
  }
  return req.send(rawBody);
}

async function createCapturedOrder(milestone, key = crypto.randomUUID()) {
  const homeowner = fixture.homeowner.cookies;
  const created = await request(app)
    .post('/api/test-payments/orders')
    .set('Cookie', homeowner)
    .send({ milestoneId: milestone.id, idempotencyKey: key });
  assert.equal(created.status, 201, created.body?.error);

  const orderId = created.body.order.id;
  const authorized = await request(app)
    .post(`/api/test-payments/orders/${orderId}/authorize`)
    .set('Cookie', homeowner)
    .send({ outcome: 'success' });
  assert.equal(authorized.status, 201, authorized.body?.error);

  const captured = await request(app)
    .post(`/api/test-payments/orders/${orderId}/capture`)
    .set('Cookie', homeowner)
    .send({});
  assert.equal(captured.status, 201, captured.body?.error);
  return { order: captured.body.order, payment: captured.body.payment };
}

async function createAuthorizedOrder(milestone, key = crypto.randomUUID()) {
  const homeowner = fixture.homeowner.cookies;
  const created = await request(app)
    .post('/api/test-payments/orders')
    .set('Cookie', homeowner)
    .send({ milestoneId: milestone.id, idempotencyKey: key });
  assert.equal(created.status, 201, created.body?.error);

  const orderId = created.body.order.id;
  const authorized = await request(app)
    .post(`/api/test-payments/orders/${orderId}/authorize`)
    .set('Cookie', homeowner)
    .send({ outcome: 'success' });
  assert.equal(authorized.status, 201, authorized.body?.error);
  return { order: authorized.body.order, payment: authorized.body.payment };
}

async function fundingEntries(milestoneId) {
  return prisma.paymentLedgerEntry.findMany({ where: { milestoneId } });
}

describe('Stage 3 - webhook verification, dedupe and captured-payment funding', () => {
  test('a genuinely captured payment funds exactly once through fundMilestone and never releases', async () => {
    const milestone = fixture.milestones[0];
    const { order, payment } = await createCapturedOrder(milestone);
    const event = buildEvent({ order, payment, milestone });

    const response = await postWebhook(app, ctx.provider, event);
    assert.equal(response.status, 201, response.body?.error);
    assert.equal(response.body.status, 'processed');

    const funded = await prisma.milestone.findUnique({ where: { id: milestone.id } });
    assert.equal(funded.status, 'funded');
    assert.ok(funded.fundedAt);

    const entries = await fundingEntries(milestone.id);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].type, 'homeowner_funding');
    assert.equal(entries[0].provider, 'test');
    assert.equal(Number(entries[0].amount), 150000);
    assert.match(entries[0].reference, new RegExp(`order=${order.id};payment=${payment.id}`));

    const project = await prisma.project.findUnique({ where: { id: milestone.projectId } });
    assert.equal(project.status, 'active');

    // Funding must not auto-release or settle anything.
    assert.equal(
      await prisma.paymentLedgerEntry.count({
        where: {
          milestoneId: milestone.id,
          type: { in: ['contractor_release', 'contractor_fee', 'homeowner_refund'] },
        },
      }),
      0
    );
    assert.equal(funded.releasedAt, null);
    assert.equal(funded.settledAt, null);
  });

  test('authorization alone never funds, and a captured event for an uncaptured order is rejected', async () => {
    const milestone = fixture.milestones[0];
    const { order, payment } = await createAuthorizedOrder(milestone);

    const authorizedEvent = buildEvent({
      type: 'payment.authorized',
      order,
      payment,
      milestone,
    });
    const ignored = await postWebhook(app, ctx.provider, authorizedEvent);
    assert.equal(ignored.status, 200, ignored.body?.error);
    assert.equal(ignored.body.status, 'ignored');

    assert.equal((await fundingEntries(milestone.id)).length, 0);
    assert.equal(
      (await prisma.milestone.findUnique({ where: { id: milestone.id } })).status,
      'awaiting_payment'
    );

    const capturedEvent = buildEvent({ order, payment, milestone });
    const rejected = await postWebhook(app, ctx.provider, capturedEvent);
    assert.equal(rejected.status, 409, rejected.body?.error);
    assert.match(rejected.body.error, /captured payment/i);
    assert.equal((await fundingEntries(milestone.id)).length, 0);
    assert.equal(
      (await prisma.milestone.findUnique({ where: { id: milestone.id } })).status,
      'awaiting_payment'
    );
  });

  test('signature is checked against the exact raw body and rejects missing or tampered values', async () => {
    const milestone = fixture.milestones[0];
    const { order, payment } = await createCapturedOrder(milestone);
    const event = buildEvent({ order, payment, milestone });
    const rawBody = bodyOf(event);

    const missing = await postWebhook(app, ctx.provider, event, { header: false });
    assert.equal(missing.status, 401);

    const badSignature = await postWebhook(app, ctx.provider, event, {
      signature: 't=1,v1=deadbeef',
    });
    assert.equal(badSignature.status, 401);

    // Same JSON values, different bytes: the signature must not verify.
    const reformatted = JSON.stringify(event, null, 2);
    const signatureForOriginal = ctx.provider.signWebhook(rawBody);
    const tampered = await postWebhook(app, ctx.provider, event, {
      body: reformatted,
      signature: signatureForOriginal,
    });
    assert.equal(tampered.status, 401);

    assert.equal((await fundingEntries(milestone.id)).length, 0);
  });

  test('validates order, payment, amount, currency and milestone association', async () => {
    const milestone = fixture.milestones[0];
    const otherMilestone = fixture.milestones[1];
    const { order, payment } = await createCapturedOrder(milestone);

    const wrongAmount = await postWebhook(
      app,
      ctx.provider,
      buildEvent({ order, payment, milestone, amountPaise: order.amountPaise + 1 })
    );
    assert.equal(wrongAmount.status, 400, wrongAmount.body?.error);
    assert.match(wrongAmount.body.error, /amount/i);

    const wrongCurrency = await postWebhook(
      app,
      ctx.provider,
      buildEvent({ order, payment, milestone, currency: 'USD' })
    );
    assert.equal(wrongCurrency.status, 400);
    assert.match(wrongCurrency.body.error, /currency/i);

    const wrongMilestone = await postWebhook(
      app,
      ctx.provider,
      buildEvent({ order, payment, milestone: otherMilestone })
    );
    assert.equal(wrongMilestone.status, 409, wrongMilestone.body?.error);
    assert.match(wrongMilestone.body.error, /milestone/i);

    const unknownOrder = await postWebhook(
      app,
      ctx.provider,
      buildEvent({
        order: { ...order, id: `order_${crypto.randomUUID()}` },
        payment,
        milestone,
      })
    );
    assert.equal(unknownOrder.status, 404);

    const unknownPayment = await postWebhook(
      app,
      ctx.provider,
      buildEvent({
        order,
        payment: { ...payment, id: `pay_${crypto.randomUUID()}` },
        milestone,
      })
    );
    assert.equal(unknownPayment.status, 404);

    const unsupported = await postWebhook(
      app,
      ctx.provider,
      { ...buildEvent({ order, payment, milestone }), type: 'payment.refunded' }
    );
    assert.equal(unsupported.status, 400);
    assert.match(unsupported.body.error, /unsupported/i);

    assert.equal((await fundingEntries(milestone.id)).length, 0);
  });

  test('sequential duplicate delivery is idempotent', async () => {
    const milestone = fixture.milestones[0];
    const { order, payment } = await createCapturedOrder(milestone);
    const event = buildEvent({ order, payment, milestone });

    const first = await postWebhook(app, ctx.provider, event);
    assert.equal(first.status, 201, first.body?.error);
    const second = await postWebhook(app, ctx.provider, event);
    assert.equal(second.status, 200, second.body?.error);
    assert.equal(second.body.status, 'duplicate');
    assert.equal(second.body.ledgerEntryId, first.body.ledgerEntryId);

    assert.equal((await fundingEntries(milestone.id)).length, 1);
  });

  test('simultaneous duplicate deliveries never double-fund', async () => {
    const milestone = fixture.milestones[0];
    const { order, payment } = await createCapturedOrder(milestone);
    const event = buildEvent({ order, payment, milestone });

    const responses = await Promise.all([
      postWebhook(app, ctx.provider, event),
      postWebhook(app, ctx.provider, event),
    ]);
    const statuses = responses.map((response) => response.status).sort();
    assert.deepEqual(statuses, [200, 201], responses.map((r) => r.body?.error).join(' | '));
    assert.equal(responses.filter((r) => r.body.status === 'processed').length, 1);
    assert.equal(responses.filter((r) => r.body.status === 'duplicate').length, 1);

    assert.equal((await fundingEntries(milestone.id)).length, 1);
    assert.equal(
      (await prisma.milestone.findUnique({ where: { id: milestone.id } })).status,
      'funded'
    );
  });

  test('the same event id with a different payload is rejected without a second funding', async () => {
    const milestone = fixture.milestones[0];
    const { order, payment } = await createCapturedOrder(milestone);
    const event = buildEvent({ order, payment, milestone });
    const first = await postWebhook(app, ctx.provider, event);
    assert.equal(first.status, 201);

    const conflicting = buildEvent({
      order,
      payment,
      milestone,
      id: event.id,
      amountPaise: order.amountPaise + 1,
    });
    const response = await postWebhook(app, ctx.provider, conflicting);
    assert.equal(response.status, 409, response.body?.error);
    assert.match(response.body.error, /different payload/i);
    assert.equal((await fundingEntries(milestone.id)).length, 1);
  });

  test('delayed events outside the signature tolerance are rejected', async () => {
    const milestone = fixture.milestones[0];
    const { order, payment } = await createCapturedOrder(milestone);
    const event = buildEvent({ order, payment, milestone });

    const oldTimestamp = Math.floor(Date.now() / 1000) - 3600;
    const response = await postWebhook(app, ctx.provider, event, { timestamp: oldTimestamp });
    assert.equal(response.status, 401);
    assert.equal((await fundingEntries(milestone.id)).length, 0);
  });

  test('out-of-order milestone funding is rejected, then succeeds after the earlier stage is funded', async () => {
    const stageTwo = fixture.milestones[1];
    const { order, payment } = await createCapturedOrder(stageTwo);
    const stageTwoEvent = buildEvent({ order, payment, milestone: stageTwo });

    const tooEarly = await postWebhook(app, ctx.provider, stageTwoEvent);
    assert.equal(tooEarly.status, 409, tooEarly.body?.error);
    assert.match(tooEarly.body.error, /in order/i);
    assert.equal((await fundingEntries(stageTwo.id)).length, 0);

    const stageOne = fixture.milestones[0];
    const stageOnePayment = await createCapturedOrder(stageOne);
    const stageOneEvent = buildEvent({
      order: stageOnePayment.order,
      payment: stageOnePayment.payment,
      milestone: stageOne,
    });
    const fundedStageOne = await postWebhook(app, ctx.provider, stageOneEvent);
    assert.equal(fundedStageOne.status, 201, fundedStageOne.body?.error);

    // Retrying the previously rejected event is safe and now succeeds.
    const retried = await postWebhook(app, ctx.provider, stageTwoEvent);
    assert.equal(retried.status, 201, retried.body?.error);
    assert.equal((await fundingEntries(stageTwo.id)).length, 1);
  });

  test('event processing remains durable across an application restart', async () => {
    const milestone = fixture.milestones[0];
    const { order, payment } = await createCapturedOrder(milestone);
    const event = buildEvent({ order, payment, milestone });
    const first = await postWebhook(app, ctx.provider, event);
    assert.equal(first.status, 201, first.body?.error);

    // New application/provider instances, same durable OS-temp store and DB.
    const restarted = await setupTestPaymentProvider({
      label,
      storePath: ctx.storePath,
      resetStore: false,
    });
    try {
      const restartedApp = createTestPaymentApp({
        provider: restarted.provider,
        store: restarted.store,
        adminId,
      });
      const replay = await postWebhook(restartedApp, restarted.provider, event);
      assert.equal(replay.status, 200, replay.body?.error);
      assert.equal(replay.body.status, 'duplicate');
      assert.equal(replay.body.ledgerEntryId, first.body.ledgerEntryId);
      assert.equal((await fundingEntries(milestone.id)).length, 1);

      // Remove the in-memory/event-cache layer entirely: the database funding
      // row and its deterministic reference still dedupe the replay.
      await restarted.store.mutate((next) => {
        next.webhookEvents = {};
      });
      const afterCacheLoss = await postWebhook(restartedApp, restarted.provider, event);
      assert.equal(afterCacheLoss.status, 200, afterCacheLoss.body?.error);
      assert.equal(afterCacheLoss.body.status, 'duplicate');
      assert.equal((await fundingEntries(milestone.id)).length, 1);
    } finally {
      await cleanupTestPaymentProvider(restarted);
    }
  });

  test('webhook funding fails closed without an existing active admin operator', async () => {
    const milestone = fixture.milestones[0];
    const { order, payment } = await createCapturedOrder(milestone);
    const event = buildEvent({ order, payment, milestone });

    // A real homeowner id is not an admin identity and must never be promoted.
    const wrongActorApp = createTestPaymentApp({
      provider: ctx.provider,
      store: ctx.store,
      adminId: fixture.homeowner.user.id,
    });
    const wrongActor = await postWebhook(wrongActorApp, ctx.provider, event);
    assert.equal(wrongActor.status, 503, wrongActor.body?.error);

    const missingActorApp = createTestPaymentApp({
      provider: ctx.provider,
      store: ctx.store,
      adminId: crypto.randomUUID(),
    });
    const missingActor = await postWebhook(missingActorApp, ctx.provider, event);
    assert.equal(missingActor.status, 503, missingActor.body?.error);

    assert.equal((await fundingEntries(milestone.id)).length, 0);
    assert.equal(
      (await prisma.milestone.findUnique({ where: { id: milestone.id } })).status,
      'awaiting_payment'
    );
  });
});
