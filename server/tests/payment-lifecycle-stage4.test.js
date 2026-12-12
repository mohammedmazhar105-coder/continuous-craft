import test, { afterEach, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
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

beforeEach(async () => {
  await resetDb();
  const label = `stage4-${Date.now()}-${crypto.randomUUID()}`;
  fixture = await paymentFixture({ prefix: label });
  ctx = await setupTestPaymentProvider({ label });
  app = createTestPaymentApp({
    provider: ctx.provider,
    store: ctx.store,
    adminId: fixture.admin.user.id,
  });
});

afterEach(async () => {
  await cleanupTestPaymentProvider(ctx);
});

async function createOrder(milestone, { authorize = false, capture = false } = {}) {
  const created = await request(app)
    .post('/api/test-payments/orders')
    .set('Cookie', fixture.homeowner.cookies)
    .send({ milestoneId: milestone.id, idempotencyKey: crypto.randomUUID() });
  assert.equal(created.status, 201, created.body?.error);
  const order = created.body.order;

  let payment = null;
  if (authorize || capture) {
    const authorized = await request(app)
      .post(`/api/test-payments/orders/${order.id}/authorize`)
      .set('Cookie', fixture.homeowner.cookies)
      .send({ outcome: 'success' });
    assert.equal(authorized.status, 201, authorized.body?.error);
    payment = authorized.body.payment;
  }

  if (capture) {
    const captured = await request(app)
      .post(`/api/test-payments/orders/${order.id}/capture`)
      .set('Cookie', fixture.homeowner.cookies)
      .send({});
    assert.equal(captured.status, 201, captured.body?.error);
    payment = captured.body.payment;
  }

  return { order: (await ctx.provider.getOrder(order.id)), payment };
}

function paymentEvent(order, payment, milestone) {
  return {
    id: `evt_${crypto.randomUUID()}`,
    type: 'payment.captured',
    createdAt: new Date().toISOString(),
    data: {
      orderId: order.id,
      paymentId: payment.id,
      amountPaise: order.amountPaise,
      currency: 'INR',
      milestoneId: milestone.id,
      projectId: milestone.projectId,
      status: 'captured',
    },
  };
}

async function postWebhook(event) {
  const body = JSON.stringify(event);
  return request(app)
    .post('/api/test-payments/webhooks')
    .set('Content-Type', 'application/json')
    .set('X-TestPay-Signature', ctx.provider.signWebhook(body))
    .send(body);
}

const cancelProject = () =>
  request(app)
    .post(`/api/admin/projects/${fixture.project.id}/status`)
    .set('Cookie', fixture.admin.cookies)
    .send({ status: 'cancelled', reason: 'Late-capture guard test' });

async function projectStatus() {
  const project = await prisma.project.findUnique({
    where: { id: fixture.project.id },
    select: { status: true },
  });
  return project.status;
}

async function waitForBlockedApprovalUpdate(timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const waiters = await prisma.$queryRaw`
      SELECT pid
      FROM pg_stat_activity
      WHERE datname = current_database()
        AND state = 'active'
        AND wait_event_type = 'Lock'
        AND query ILIKE '%UPDATE%milestones%'
      LIMIT 1
    `;
    if (waiters.length) return;
    await delay(25);
  }
  throw new Error('approval did not block on the milestone row lock');
}

async function prepareSubmittedMilestone(milestoneId) {
  const now = new Date();
  await prisma.milestone.update({
    where: { id: milestoneId },
    data: {
      status: 'submitted',
      fundedAt: now,
      completionSubmittedAt: now,
    },
  });
  await prisma.milestoneProof.create({
    data: {
      milestoneId,
      storagePath: '/tmp/approval-race-proof.png',
      mimeType: 'image/png',
      size: 68,
      caption: 'Completed stage',
    },
  });
}

describe('Stage 4 follow-up - late-capture cancellation guard', () => {
  test('cancellation is blocked while a captured test payment has no funding ledger row', async () => {
    const milestone = fixture.milestones[0];
    const { order, payment } = await createOrder(milestone, { capture: true });
    assert.equal(
      await prisma.paymentLedgerEntry.count({ where: { milestoneId: milestone.id } }),
      0
    );

    const blocked = await cancelProject();
    assert.equal(blocked.status, 409, blocked.body?.error);
    assert.match(blocked.body.error, /captured test payment/i);
    assert.equal(await projectStatus(), 'planning');

    const funded = await postWebhook(paymentEvent(order, payment, milestone));
    assert.equal(funded.status, 201, funded.body?.error);
    assert.equal(funded.body.status, 'processed');
    assert.equal(
      await prisma.paymentLedgerEntry.count({
        where: { milestoneId: milestone.id, type: 'homeowner_funding' },
      }),
      1
    );

    // Once the payment is recorded, the guard no longer fires. Cancellation is
    // still refused for the existing reason: funded work must be settled first.
    const blockedAfterRecording = await cancelProject();
    assert.equal(blockedAfterRecording.status, 409, blockedAfterRecording.body?.error);
    assert.match(blockedAfterRecording.body.error, /cancellation settlement panel/i);
    assert.equal(await projectStatus(), 'active');
  });

  test('authorization, capture and new orders are rejected after cancellation', async () => {
    const milestone = fixture.milestones[0];
    const authorizedOrder = await createOrder(milestone, { authorize: true });
    const unstartedOrder = await createOrder(milestone);

    const cancelled = await cancelProject();
    assert.equal(cancelled.status, 200, cancelled.body?.error);
    assert.equal(await projectStatus(), 'cancelled');

    const lateCapture = await request(app)
      .post(`/api/test-payments/orders/${authorizedOrder.order.id}/capture`)
      .set('Cookie', fixture.homeowner.cookies)
      .send({});
    assert.equal(lateCapture.status, 409, lateCapture.body?.error);
    assert.match(lateCapture.body.error, /project is cancelled/i);

    const lateAuthorization = await request(app)
      .post(`/api/test-payments/orders/${unstartedOrder.order.id}/authorize`)
      .set('Cookie', fixture.homeowner.cookies)
      .send({ outcome: 'success' });
    assert.equal(lateAuthorization.status, 409, lateAuthorization.body?.error);
    assert.match(lateAuthorization.body.error, /project is cancelled/i);

    const lateOrder = await request(app)
      .post('/api/test-payments/orders')
      .set('Cookie', fixture.homeowner.cookies)
      .send({ milestoneId: milestone.id, idempotencyKey: crypto.randomUUID() });
    assert.equal(lateOrder.status, 409, lateOrder.body?.error);
    assert.match(lateOrder.body.error, /project is cancelled/i);

    assert.equal(
      await prisma.paymentLedgerEntry.count({ where: { projectId: fixture.project.id } }),
      0
    );
    assert.equal(
      (await ctx.provider.getOrder(authorizedOrder.order.id)).status,
      'authorized'
    );
    assert.equal((await ctx.provider.getOrder(unstartedOrder.order.id)).status, 'created');
  });
});

describe('Stage 4 follow-up - F1 compare-and-set approval', () => {
  test('approval cannot overwrite a status changed after the milestone was read', async () => {
    const milestone = fixture.milestones[0];
    await prepareSubmittedMilestone(milestone.id);

    let lockAcquiredResolve;
    const lockAcquired = new Promise((resolve) => {
      lockAcquiredResolve = resolve;
    });
    let releaseLockResolve;
    const releaseLock = new Promise((resolve) => {
      releaseLockResolve = resolve;
    });

    // Hold the milestone row, let approval pass its status/proof checks and block
    // on the compare-and-set update, then change the status before releasing it.
    const lockTransaction = prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`
          SELECT "id" FROM "milestones" WHERE "id" = ${milestone.id} FOR UPDATE
        `;
        lockAcquiredResolve();
        await releaseLock;
        await tx.milestone.update({
          where: { id: milestone.id },
          data: { status: 'refunded' },
        });
      },
      { timeout: 15000 }
    );

    await lockAcquired;
    const approvalPromise = (async () =>
      request(app)
        .post(`/api/homeowner/milestones/${milestone.id}/approve`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ reason: 'Matches the agreed scope' }))();

    try {
      await waitForBlockedApprovalUpdate();
    } finally {
      releaseLockResolve();
    }
    await lockTransaction;
    const approval = await approvalPromise;

    assert.equal(approval.status, 409, approval.body?.error);
    assert.match(approval.body.error, /changed while it was being approved/i);
    const after = await prisma.milestone.findUnique({
      where: { id: milestone.id },
      select: { status: true },
    });
    assert.equal(after.status, 'refunded');
    assert.equal(
      await prisma.statusHistory.count({
        where: { entityType: 'milestone', entityId: milestone.id, toStatus: 'approved' },
      }),
      0
    );
  });
});
