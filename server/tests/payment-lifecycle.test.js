import test, { afterEach, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { prisma } from '../src/db.js';
import { resetDb } from './helpers.js';
import { createHomeowner } from './helpers.js';
import { paymentFixture } from './paymentFixtures.js';
import { cleanupTestPaymentProvider, createTestPaymentApp, setupTestPaymentProvider } from './support/testPayments/fixtures.js';
import { moneyToPaise, paiseToMoney } from './support/testPayments/amounts.js';

let ctx;
let app;
let fixture;

beforeEach(async () => {
  await resetDb();
  ctx = await setupTestPaymentProvider({ label: `stage2-${Date.now()}` });
  app = createTestPaymentApp(ctx);
  fixture = await paymentFixture({ prefix: 'stage2' });
});

afterEach(async () => {
  await cleanupTestPaymentProvider(ctx);
});

function asHomeowner(method, path, body) {
  return request(app)[method](path)
    .set('Cookie', fixture.homeowner.cookies)
    .send(body);
}

describe('Stage 2 - orders, authorization, capture and signatures', () => {
  test('order amount comes from the milestone, never from the browser', async () => {
    const milestone = fixture.milestones[0];
    const expectedPaise = moneyToPaise(milestone.amount.toString());

    const tampered = await asHomeowner('post', '/api/test-payments/orders', {
      milestoneId: milestone.id,
      amountPaise: expectedPaise + 1,
    });
    assert.equal(tampered.status, 400, tampered.body?.error);
    assert.match(tampered.body.error, /must match the milestone amount/i);

    const created = await asHomeowner('post', '/api/test-payments/orders', {
      milestoneId: milestone.id,
    });
    assert.equal(created.status, 201, created.body?.error);
    assert.equal(created.body.order.amountPaise, expectedPaise);
    assert.equal(created.body.order.status, 'created');
    assert.equal(created.body.order.projectId, milestone.projectId);
  });

  test('a different homeowner cannot read or operate the order', async () => {
    const created = await asHomeowner('post', '/api/test-payments/orders', {
      milestoneId: fixture.milestones[0].id,
    });
    assert.equal(created.status, 201);

    const other = await createHomeowner({ email: 'stage2-other@test.local' });
    const read = await request(app)
      .get(`/api/test-payments/orders/${created.body.order.id}`)
      .set('Cookie', other.cookies);
    assert.equal(read.status, 404);

    const authorize = await request(app)
      .post(`/api/test-payments/orders/${created.body.order.id}/authorize`)
      .set('Cookie', other.cookies)
      .send({ outcome: 'success' });
    assert.equal(authorize.status, 404);
  });

  test('authorized-only never funds; capture changes provider state only', async () => {
    const milestone = fixture.milestones[0];
    const created = await asHomeowner('post', '/api/test-payments/orders', {
      milestoneId: milestone.id,
      idempotencyKey: 'auth-only',
    });
    const orderId = created.body.order.id;

    const authorized = await asHomeowner('post', `/api/test-payments/orders/${orderId}/authorize`, {
      outcome: 'success',
    });
    assert.equal(authorized.status, 201, authorized.body?.error);
    assert.equal(authorized.body.order.status, 'authorized');
    assert.equal(authorized.body.payment.status, 'authorized');

    const stillUnfunded = await prisma.milestone.findUnique({ where: { id: milestone.id } });
    assert.equal(stillUnfunded.status, 'awaiting_payment');
    assert.equal(await prisma.paymentLedgerEntry.count({ where: { milestoneId: milestone.id } }), 0);

    const captured = await asHomeowner('post', `/api/test-payments/orders/${orderId}/capture`, {});
    assert.equal(captured.status, 201, captured.body?.error);
    assert.equal(captured.body.payment.status, 'captured');
    assert.equal(captured.body.order.status, 'captured');
    assert.equal(typeof captured.body.signature, 'string');

    // Stage 2 has no webhook delivery yet: capture must not create a ledger row.
    assert.equal(await prisma.paymentLedgerEntry.count({ where: { milestoneId: milestone.id } }), 0);
  });

  test('capture requires authorization and rejects wrong amounts', async () => {
    const created = await asHomeowner('post', '/api/test-payments/orders', {
      milestoneId: fixture.milestones[0].id,
    });
    const orderId = created.body.order.id;

    const premature = await asHomeowner('post', `/api/test-payments/orders/${orderId}/capture`, {});
    assert.equal(premature.status, 409);

    await asHomeowner('post', `/api/test-payments/orders/${orderId}/authorize`, { outcome: 'success' });
    const wrongAmount = await asHomeowner('post', `/api/test-payments/orders/${orderId}/capture`, {
      amountPaise: created.body.order.amountPaise + 1,
    });
    assert.equal(wrongAmount.status, 400);
    assert.match(wrongAmount.body.error, /match the order amount/i);
  });

  test('failed authorization does not fund and can be retried with a new attempt', async () => {
    const milestone = fixture.milestones[0];
    const created = await asHomeowner('post', '/api/test-payments/orders', {
      milestoneId: milestone.id,
    });
    const orderId = created.body.order.id;

    const failed = await asHomeowner('post', `/api/test-payments/orders/${orderId}/authorize`, {
      outcome: 'failure',
    });
    assert.equal(failed.status, 201, failed.body?.error);
    assert.equal(failed.body.order.status, 'failed');
    assert.equal(failed.body.payment.status, 'failed');
    assert.equal(await prisma.paymentLedgerEntry.count({ where: { milestoneId: milestone.id } }), 0);
    assert.equal(
      (await prisma.milestone.findUnique({ where: { id: milestone.id } })).status,
      'awaiting_payment'
    );

    const retried = await asHomeowner('post', `/api/test-payments/orders/${orderId}/authorize`, {
      outcome: 'success',
    });
    assert.equal(retried.status, 201, retried.body?.error);
    assert.notEqual(retried.body.payment.id, failed.body.payment.id);
    assert.equal(retried.body.payment.status, 'authorized');

    const captured = await asHomeowner('post', `/api/test-payments/orders/${orderId}/capture`, {});
    assert.equal(captured.status, 201, captured.body?.error);
    assert.equal(captured.body.payment.status, 'captured');
  });

  test('idempotency key returns the same order instead of a duplicate', async () => {
    const first = await asHomeowner('post', '/api/test-payments/orders', {
      milestoneId: fixture.milestones[0].id,
      idempotencyKey: 'same-key',
    });
    const second = await asHomeowner('post', '/api/test-payments/orders', {
      milestoneId: fixture.milestones[0].id,
      idempotencyKey: 'same-key',
    });
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    assert.equal(first.body.order.id, second.body.order.id);
    assert.equal(countOrders(ctx), 1);
  });

  test('checkout signatures verify, and tampered or missing signatures fail', async () => {
    const created = await asHomeowner('post', '/api/test-payments/orders', {
      milestoneId: fixture.milestones[0].id,
    });
    const orderId = created.body.order.id;
    await asHomeowner('post', `/api/test-payments/orders/${orderId}/authorize`, { outcome: 'success' });
    const captured = await asHomeowner('post', `/api/test-payments/orders/${orderId}/capture`, {});
    assert.equal(captured.status, 201);
    const { payment, signature } = captured.body;

    const good = await asHomeowner('post', '/api/test-payments/verify-payment', {
      orderId,
      paymentId: payment.id,
      amountPaise: captured.body.order.amountPaise,
      signature,
    });
    assert.equal(good.status, 200);
    assert.equal(good.body.valid, true);

    const tampered = await asHomeowner('post', '/api/test-payments/verify-payment', {
      orderId,
      paymentId: payment.id,
      amountPaise: captured.body.order.amountPaise + 1,
      signature,
    });
    assert.equal(tampered.status, 401);
    assert.equal(tampered.body.valid, false);

    const missing = await asHomeowner('post', '/api/test-payments/verify-payment', {
      orderId,
      paymentId: payment.id,
      amountPaise: captured.body.order.amountPaise,
    });
    assert.equal(missing.status, 401);
    assert.equal(missing.body.valid, false);
  });

  test('paise conversion is exact for one paisa and two-decimal amounts', () => {
    assert.equal(moneyToPaise('0.01'), 1);
    assert.equal(moneyToPaise('10.00'), 1000);
    assert.equal(moneyToPaise('150000.00'), 15000000);
    assert.equal(paiseToMoney(1), 0.01);
    assert.equal(paiseToMoney(15000000), 150000);
    assert.throws(() => moneyToPaise('1.001'), /Invalid money amount/i);
    assert.throws(() => moneyToPaise('-1'), /Invalid money amount/i);
  });
});

function countOrders(context) {
  return Object.keys(context.store.snapshot().orders).length;
}
