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
  label = `stage5-${Date.now()}-${crypto.randomUUID()}`;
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

function requestAs(method, path, cookies, body = {}) {
  return request(app)[method](path).set('Cookie', cookies).send(body);
}

function fundingRequests(milestone) {
  const make = (reference) =>
    requestAs('post', `/api/admin/milestones/${milestone.id}/fund`, fixture.admin.cookies, {
      amount: Number(milestone.amount),
      reference,
    });
  return make;
}

async function createOrder(milestone, idempotencyKey = crypto.randomUUID()) {
  const response = await requestAs(
    'post',
    '/api/test-payments/orders',
    fixture.homeowner.cookies,
    { milestoneId: milestone.id, idempotencyKey }
  );
  assert.equal(response.status, 201, response.body?.error);
  return response.body.order;
}

async function createCapturedOrder(milestone) {
  const order = await createOrder(milestone);
  const authorized = await requestAs(
    'post',
    `/api/test-payments/orders/${order.id}/authorize`,
    fixture.homeowner.cookies,
    { outcome: 'success' }
  );
  assert.equal(authorized.status, 201, authorized.body?.error);

  const captured = await requestAs(
    'post',
    `/api/test-payments/orders/${order.id}/capture`,
    fixture.homeowner.cookies
  );
  assert.equal(captured.status, 201, captured.body?.error);
  return { order: await ctx.provider.getOrder(order.id), payment: captured.body.payment };
}

function paymentEvent({ order, payment, milestone, event = eventId() }) {
  return {
    id: event,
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
  const rawBody = JSON.stringify(event);
  return request(app)
    .post('/api/test-payments/webhooks')
    .set('Content-Type', 'application/json')
    .set('X-TestPay-Signature', ctx.provider.signWebhook(rawBody))
    .send(rawBody);
}

async function seedFunding(milestone, reference = `seed-${crypto.randomUUID()}`) {
  return prisma.$transaction((tx) =>
    ctx.provider.recordFunding(tx, {
      actor: fixture.admin.user,
      projectId: milestone.projectId,
      milestoneId: milestone.id,
      amount: Number(milestone.amount),
      reference,
      note: 'Stage 5 concurrency fixture',
    })
  );
}

function ledgerRows(milestoneId) {
  return prisma.paymentLedgerEntry.findMany({ where: { milestoneId } });
}

function byType(rows, type) {
  return rows.filter((row) => row.type === type);
}

describe('Stage 5 - concurrency and races', () => {
  test('S38 concurrent funding for one milestone creates one funding row', async () => {
    const milestone = fixture.milestones[0];
    const fund = fundingRequests(milestone);

    const responses = await Promise.all([fund('race-fund-a'), fund('race-fund-b')]);
    assert.deepEqual(
      responses.map((response) => response.status).sort(),
      [201, 409],
      responses.map((response) => response.body?.error).join(' | ')
    );

    const rows = await ledgerRows(milestone.id);
    const funding = byType(rows, 'homeowner_funding');
    assert.equal(funding.length, 1);
    assert.equal(Number(funding[0].amount), Number(milestone.amount));

    const after = await prisma.milestone.findUnique({ where: { id: milestone.id } });
    assert.equal(after.status, 'funded');
  });

  test('S39 two captured payments for one milestone fund once and leave the loser as an orphan capture', async () => {
    const milestone = fixture.milestones[0];
    const first = await createCapturedOrder(milestone);
    const second = await createCapturedOrder(milestone);

    const responses = await Promise.all([
      postWebhook(paymentEvent({ ...first, milestone })),
      postWebhook(paymentEvent({ ...second, milestone })),
    ]);
    assert.deepEqual(
      responses.map((response) => response.status).sort(),
      [201, 409],
      responses.map((response) => response.body?.error).join(' | ')
    );

    const rows = await ledgerRows(milestone.id);
    const funding = byType(rows, 'homeowner_funding');
    assert.equal(funding.length, 1);

    const fundedOrder = [first, second].find(({ order }) =>
      funding[0].reference.includes(`order=${order.id}`)
    );
    const orphan = [first, second].find(({ order }) => order.id !== fundedOrder.order.id);
    assert.ok(fundedOrder, 'the funding reference must identify one of the captured orders');
    assert.ok(orphan, 'the second captured order must be identifiable');

    // The loser remains provider-captured money with no application ledger row.
    const orphanOrder = await ctx.provider.getOrder(orphan.order.id);
    assert.equal(orphanOrder.status, 'captured');
    assert.equal(
      await prisma.paymentLedgerEntry.count({
        where: { milestoneId: milestone.id, type: 'homeowner_funding' },
      }),
      1
    );
    assert.equal((await prisma.milestone.findUnique({ where: { id: milestone.id } })).status, 'funded');
  });

  test('S40 simultaneous admin release writes exactly one release and one fee', async () => {
    const milestone = fixture.milestones[0];
    await seedFunding(milestone, `seed-release-${crypto.randomUUID()}`);
    await prisma.milestone.update({
      where: { id: milestone.id },
      data: { status: 'approved', fundedAt: new Date() },
    });

    const gross = Number(milestone.amount);
    const net = Math.round(gross * 0.9 * 100) / 100;
    const release = (reference) =>
      requestAs('post', `/api/admin/milestones/${milestone.id}/release`, fixture.admin.cookies, {
        amount: net,
        reference,
      });

    const responses = await Promise.all([release('race-release-a'), release('race-release-b')]);
    assert.deepEqual(
      responses.map((response) => response.status).sort(),
      [201, 409],
      responses.map((response) => response.body?.error).join(' | ')
    );

    const rows = await ledgerRows(milestone.id);
    const releases = byType(rows, 'contractor_release');
    const fees = byType(rows, 'contractor_fee');
    assert.equal(releases.length, 1);
    assert.equal(fees.length, 1);
    assert.equal(Number(releases[0].amount), net);
    assert.equal(Number(fees[0].amount), gross - net);

    const after = await prisma.milestone.findUnique({ where: { id: milestone.id } });
    assert.equal(after.status, 'released');
  });

  test('S41 concurrent funding and release never releases an unfunded or unapproved milestone', async () => {
    const milestone = fixture.milestones[0];
    const gross = Number(milestone.amount);
    const net = Math.round(gross * 0.9 * 100) / 100;

    const [funded, released] = await Promise.all([
      fundingRequests(milestone)(`race-fund-release-${crypto.randomUUID()}`),
      requestAs('post', `/api/admin/milestones/${milestone.id}/release`, fixture.admin.cookies, {
        amount: net,
        reference: `race-release-unfunded-${crypto.randomUUID()}`,
      }),
    ]);

    assert.equal(funded.status, 201, funded.body?.error);
    assert.equal(released.status, 409, released.body?.error);

    const rows = await ledgerRows(milestone.id);
    assert.equal(byType(rows, 'homeowner_funding').length, 1);
    assert.equal(byType(rows, 'contractor_release').length, 0);
    assert.equal(byType(rows, 'contractor_fee').length, 0);

    const after = await prisma.milestone.findUnique({ where: { id: milestone.id } });
    assert.equal(after.status, 'funded');
  });

  test('S42 concurrent order creation creates separate orders but no money until one is captured and funded', async () => {
    const milestone = fixture.milestones[0];
    const [first, second] = await Promise.all([
      createOrder(milestone),
      createOrder(milestone),
    ]);

    assert.notEqual(first.id, second.id);
    assert.equal(Object.keys(ctx.store.snapshot().orders).length, 2);
    assert.equal(await prisma.paymentLedgerEntry.count({ where: { milestoneId: milestone.id } }), 0);

    const captured = await requestAs(
      'post',
      `/api/test-payments/orders/${first.id}/authorize`,
      fixture.homeowner.cookies,
      { outcome: 'success' }
    );
    assert.equal(captured.status, 201, captured.body?.error);
    const paid = await requestAs(
      'post',
      `/api/test-payments/orders/${first.id}/capture`,
      fixture.homeowner.cookies
    );
    assert.equal(paid.status, 201, paid.body?.error);

    const webhook = await postWebhook(
      paymentEvent({
        order: await ctx.provider.getOrder(first.id),
        payment: paid.body.payment,
        milestone,
      })
    );
    assert.equal(webhook.status, 201, webhook.body?.error);

    assert.equal(await prisma.paymentLedgerEntry.count({ where: { milestoneId: milestone.id } }), 1);
    assert.equal((await ctx.provider.getOrder(second.id)).status, 'created');
  });

  test('S43 approval racing an issue never leaves a disputed milestone approved (F1 race)', async () => {
    const milestone = fixture.milestones[0];
    await prisma.milestone.update({
      where: { id: milestone.id },
      data: {
        status: 'completed_pending_approval',
        fundedAt: new Date(),
        completionSubmittedAt: new Date(),
      },
    });
    await prisma.milestoneProof.create({
      data: {
        milestoneId: milestone.id,
        uploadedById: fixture.contractor.user.id,
        storagePath: '/tmp/stage5-approval-race.png',
        mimeType: 'image/png',
        size: 68,
        caption: 'Stage 5 proof',
      },
    });

    const [approval, issue] = await Promise.all([
      requestAs(
        'post',
        `/api/homeowner/milestones/${milestone.id}/approve`,
        fixture.homeowner.cookies,
        { reason: 'Matches the agreed scope' }
      ),
      requestAs(
        'post',
        `/api/homeowner/projects/${fixture.project.id}/issues`,
        fixture.homeowner.cookies,
        {
          title: 'Race issue',
          description: 'Raised while approval was being recorded',
          milestoneId: milestone.id,
        }
      ),
    ]);

    assert.equal(issue.status, 201, issue.body?.error);
    assert.ok([200, 409].includes(approval.status), approval.body?.error);

    const after = await prisma.milestone.findUnique({ where: { id: milestone.id } });
    assert.equal(after.status, 'disputed');
    assert.equal(
      await prisma.issue.count({
        where: { milestoneId: milestone.id, status: { in: ['open', 'in_progress'] } },
      }),
      1
    );
    const approvalHistory = await prisma.statusHistory.count({
      where: {
        entityType: 'milestone',
        entityId: milestone.id,
        fromStatus: 'completed_pending_approval',
        toStatus: 'approved',
      },
    });
    if (approval.status === 200) {
      // Approval won first; the issue must still have moved the milestone to disputed.
      // This is the dangerous ordering the F1 compare-and-set was meant to prevent from
      // leaving an approved terminal state behind.
      assert.equal(approvalHistory, 1);
    } else {
      assert.equal(approval.status, 409);
      assert.equal(approvalHistory, 0);
    }
    assert.equal(await prisma.paymentLedgerEntry.count({ where: { milestoneId: milestone.id } }), 0);
  });

  test('S44 funding races cancellation settlement without orphaning ledger rows', async () => {
    const milestone = fixture.milestones[0];
    const settle = () =>
      requestAs(
        'post',
        `/api/admin/projects/${fixture.project.id}/cancellation/settle`,
        fixture.admin.cookies,
        {
          reason: 'Stage 5 cancellation race',
          reference: `race-settle-${crypto.randomUUID()}`,
          milestones: [{ milestoneId: milestone.id, completedWorkValue: 0 }],
        }
      );

    const [funded, settled] = await Promise.all([
      fundingRequests(milestone)(`race-fund-cancel-${crypto.randomUUID()}`),
      settle(),
    ]);

    assert.equal(funded.status, 201, funded.body?.error);
    assert.ok([201, 409].includes(settled.status), settled.body?.error);

    const rows = await ledgerRows(milestone.id);
    assert.equal(byType(rows, 'homeowner_funding').length, 1);

    if (settled.status === 409) {
      // The settlement read before funding committed. It must not have written
      // any split rows, and the funded milestone must still be settleable.
      const project = await prisma.project.findUnique({ where: { id: fixture.project.id } });
      const after = await prisma.milestone.findUnique({ where: { id: milestone.id } });
      assert.equal(project.status, 'active');
      assert.equal(after.status, 'funded');
      assert.equal(byType(rows, 'contractor_release').length, 0);
      assert.equal(byType(rows, 'contractor_fee').length, 0);
      assert.equal(byType(rows, 'homeowner_refund').length, 0);

      const retried = await settle();
      assert.equal(retried.status, 201, retried.body?.error);
    }

    const finalRows = await ledgerRows(milestone.id);
    const project = await prisma.project.findUnique({ where: { id: fixture.project.id } });
    const after = await prisma.milestone.findUnique({ where: { id: milestone.id } });
    assert.equal(project.status, 'cancelled');
    assert.equal(after.status, 'refunded');
    assert.equal(byType(finalRows, 'contractor_release').length, 0);
    assert.equal(byType(finalRows, 'contractor_fee').length, 0);
    const refunds = byType(finalRows, 'homeowner_refund');
    assert.equal(refunds.length, 1);
    assert.equal(Number(refunds[0].amount), Number(milestone.amount));
  });

  test('S45 concurrent webhook deliveries for the same order fund once and dedupe the loser', async () => {
    const milestone = fixture.milestones[0];
    const { order, payment } = await createCapturedOrder(milestone);
    const firstEvent = paymentEvent({ order, payment, milestone });
    const secondEvent = paymentEvent({ order, payment, milestone });

    const responses = await Promise.all([postWebhook(firstEvent), postWebhook(secondEvent)]);
    assert.deepEqual(
      responses.map((response) => response.status).sort(),
      [200, 201],
      responses.map((response) => response.body?.error).join(' | ')
    );
    assert.equal(responses.filter((response) => response.body.status === 'processed').length, 1);
    assert.equal(responses.filter((response) => response.body.status === 'duplicate').length, 1);

    const rows = await ledgerRows(milestone.id);
    assert.equal(byType(rows, 'homeowner_funding').length, 1);
    assert.equal((await prisma.milestone.findUnique({ where: { id: milestone.id } })).status, 'funded');
  });

  test('S45b concurrent full refund attempts write one refund row (refund path remains blocked/limited)', async () => {
    const milestone = fixture.milestones[0];
    await seedFunding(milestone, `seed-refund-${crypto.randomUUID()}`);
    await prisma.milestone.update({
      where: { id: milestone.id },
      data: { status: 'funded', fundedAt: new Date() },
    });

    const refund = (reference) =>
      requestAs('post', `/api/admin/milestones/${milestone.id}/refund`, fixture.admin.cookies, {
        amount: Number(milestone.amount),
        reference,
      });

    const responses = await Promise.all([refund('race-refund-a'), refund('race-refund-b')]);
    assert.deepEqual(
      responses.map((response) => response.status).sort(),
      [201, 409],
      responses.map((response) => response.body?.error).join(' | ')
    );

    const rows = await ledgerRows(milestone.id);
    const refunds = byType(rows, 'homeowner_refund');
    assert.equal(refunds.length, 1);
    assert.equal(Number(refunds[0].amount), Number(milestone.amount));
    assert.equal((await prisma.milestone.findUnique({ where: { id: milestone.id } })).status, 'refunded');
  });

  test('F2 remains PARTIALLY VERIFIED: historical snapshots are immutable, release resolves the latest accepted agreement', async () => {
    const milestone = fixture.milestones[0];
    await seedFunding(milestone, `f2-funding-${crypto.randomUUID()}`);
    await prisma.milestone.update({
      where: { id: milestone.id },
      data: { status: 'approved', fundedAt: new Date() },
    });

    const original = await prisma.agreement.findUnique({ where: { id: fixture.agreement.id } });
    assert.equal(Number(original.contractorFeeRate), 0.1);

    const amendment = await requestAs(
      'post',
      `/api/admin/agreements/${fixture.agreement.id}/amend`,
      fixture.admin.cookies,
      { reason: 'F2 characterization: change the contractor rate', contractorFeeRate: 0.2 }
    );
    assert.equal(amendment.status, 201, amendment.body?.error);

    const amendedId = amendment.body.agreement.id;
    const homeownerAccepted = await requestAs(
      'post',
      `/api/homeowner/agreements/${amendedId}/accept`,
      fixture.homeowner.cookies
    );
    assert.equal(homeownerAccepted.status, 200, homeownerAccepted.body?.error);

    const contractorAccepted = await requestAs(
      'post',
      `/api/contractor/agreements/${amendedId}/accept`,
      fixture.contractor.cookies
    );
    assert.equal(contractorAccepted.status, 200, contractorAccepted.body?.error);

    // The original agreement version is untouched by the amendment.
    const originalAfter = await prisma.agreement.findUnique({
      where: { id: fixture.agreement.id },
    });
    assert.equal(Number(originalAfter.contractorFeeRate), 0.1);

    const latest = await prisma.agreement.findUnique({ where: { id: amendedId } });
    assert.equal(Number(latest.contractorFeeRate), 0.2);

    // Known limitation, not an approval of the rule: release reads the latest
    // accepted agreement rather than a fee snapshot captured at funding time.
    // F2 stays PARTIALLY VERIFIED until that product rule is approved.
    const gross = Number(milestone.amount);
    const latestNet = Math.round(gross * 0.8 * 100) / 100;
    const release = await requestAs(
      'post',
      `/api/admin/milestones/${milestone.id}/release`,
      fixture.admin.cookies,
      { amount: latestNet, reference: `f2-release-${crypto.randomUUID()}` }
    );
    assert.equal(release.status, 201, release.body?.error);

    const rows = await ledgerRows(milestone.id);
    assert.equal(Number(byType(rows, 'contractor_release')[0].amount), latestNet);
    assert.equal(Number(byType(rows, 'contractor_fee')[0].amount), gross - latestNet);
  });
});
