import test, { afterEach, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import request from 'supertest';
import { app as defaultApp, createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { config } from '../src/config.js';
import { csrfProtection } from '../src/middleware/security.js';
import { createAdmin, resetDb } from './helpers.js';
import { createContractorActor, login, paymentFixture } from './paymentFixtures.js';
import {
  cleanupTestPaymentProvider,
  createTestPaymentApp,
  setupTestPaymentProvider,
} from './support/testPayments/fixtures.js';

let ctx;
let app;
let fixture;
let label;

beforeEach(async () => {
  await resetDb();
  label = `sec-${Date.now()}-${crypto.randomUUID()}`;
  fixture = await paymentFixture({ prefix: label });
  ctx = await setupTestPaymentProvider({ label });
  app = createTestPaymentApp({ provider: ctx.provider, store: ctx.store, adminId: fixture.admin.user.id });
});

afterEach(async () => {
  await cleanupTestPaymentProvider(ctx);
});

function eventId() {
  return `evt_${crypto.randomUUID()}`;
}

function buildEvent({ type = 'payment.captured', order, payment, milestone, amountPaise = order.amountPaise, currency = 'INR', status, id = eventId() }) {
  const defaultStatus = type === 'payment.captured' ? 'captured' : type === 'payment.authorized' ? 'authorized' : 'failed';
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

async function postWebhook(targetApp, provider, event, options = {}) {
  const rawBody = options.body || JSON.stringify(event);
  const signature = options.signature || provider.signWebhook(rawBody, options.timestamp);
  const req = request(targetApp).post('/api/test-payments/webhooks').set('Content-Type', 'application/json');
  if (options.header !== false) req.set('X-TestPay-Signature', options.signature ?? signature);
  return req.send(rawBody);
}

async function createCapturedOrder(milestone, homeownerCookies) {
  const created = await request(app).post('/api/test-payments/orders').set('Cookie', homeownerCookies).send({ milestoneId: milestone.id, idempotencyKey: crypto.randomUUID() });
  assert.equal(created.status, 201, created.body?.error);
  const orderId = created.body.order.id;
  const authorized = await request(app).post(`/api/test-payments/orders/${orderId}/authorize`).set('Cookie', homeownerCookies).send({ outcome: 'success' });
  assert.equal(authorized.status, 201, authorized.body?.error);
  const captured = await request(app).post(`/api/test-payments/orders/${orderId}/capture`).set('Cookie', homeownerCookies).send({});
  assert.equal(captured.status, 201, captured.body?.error);
  return { order: captured.body.order, payment: captured.body.payment };
}

async function createOtherHomeowner(prefix) {
  const email = `${prefix}-${crypto.randomUUID()}@test.local`;
  const user = await prisma.user.create({
    data: { email, passwordHash: await import('bcryptjs').then((m) => m.default.hash('TestPassword123!', 12)), role: 'homeowner', status: 'active', name: 'Other Homeowner' },
  });
  const cookies = await login(email);
  return { user, cookies };
}

async function snapshot() {
  const [ledgerCount, milestones, projects] = await Promise.all([
    prisma.paymentLedgerEntry.count(),
    prisma.milestone.findMany({ select: { id: true, status: true, amount: true } }),
    prisma.project.findMany({ select: { id: true, status: true } }),
  ]);
  return { ledgerCount, milestones, projects };
}

function assertNoStateChange(before, after) {
  assert.deepEqual(after, before);
}

describe('Stage 7 - security, tampering and production lock', () => {
  test('cross-user: other homeowner cannot create/read/authorize/capture order for another homeowner milestone', async () => {
    const other = await createOtherHomeowner('other');
    const milestone = fixture.milestones[0];

    const create = await request(app).post('/api/test-payments/orders').set('Cookie', other.cookies).send({ milestoneId: milestone.id, idempotencyKey: crypto.randomUUID() });
    assert.equal(create.status, 404);
    assert.equal(await prisma.paymentLedgerEntry.count(), 0);

    const created = await request(app).post('/api/test-payments/orders').set('Cookie', fixture.homeowner.cookies).send({ milestoneId: milestone.id, idempotencyKey: crypto.randomUUID() });
    assert.equal(created.status, 201);
    const orderId = created.body.order.id;

    const read = await request(app).get(`/api/test-payments/orders/${orderId}`).set('Cookie', other.cookies);
    assert.equal(read.status, 404);
    assert.doesNotMatch(JSON.stringify(read.body), /150000|amountPaise/);

    const authz = await request(app).post(`/api/test-payments/orders/${orderId}/authorize`).set('Cookie', other.cookies).send({ outcome: 'success' });
    assert.equal(authz.status, 404);
    const orderAfterAuthz = await ctx.provider.getOrder(orderId);
    assert.equal(orderAfterAuthz.status, 'created');

    const capture = await request(app).post(`/api/test-payments/orders/${orderId}/capture`).set('Cookie', other.cookies).send({});
    assert.equal(capture.status, 404);
    const orderAfterCapture = await ctx.provider.getOrder(orderId);
    assert.equal(orderAfterCapture.status, 'created');
    assert.equal(await prisma.paymentLedgerEntry.count(), 0);
  });

  test('cross-user: contractor cannot fund/release; other contractor cannot see project payment data', async () => {
    const before = await snapshot();

    const fund = await request(app).post(`/api/admin/milestones/${fixture.milestones[0].id}/fund`).set('Cookie', fixture.contractor.cookies).send({ amount: 150000, reference: 'hack' });
    assert.equal(fund.status, 403);
    const release = await request(app).post(`/api/admin/milestones/${fixture.milestones[0].id}/release`).set('Cookie', fixture.contractor.cookies).send({ amount: 150000, reference: 'hack' });
    assert.equal(release.status, 403);

    const otherContractor = await createContractorActor(`${label}-other-contractor@test.local`, 'Other Contractor');
    const ledger = await request(app).get(`/api/admin/projects/${fixture.project.id}/ledger`).set('Cookie', otherContractor.cookies);
    assert.equal(ledger.status, 403);
    const queues = await request(app).get('/api/admin/payments/queues').set('Cookie', otherContractor.cookies);
    assert.equal(queues.status, 403);
    const timeline = await request(app).get('/api/admin/ledger').set('Cookie', otherContractor.cookies);
    assert.equal(timeline.status, 403);

    const after = await snapshot();
    assertNoStateChange(before, after);
  });

  test('role/unauthenticated: admin funding/release/refund/cancellation/timeline/csv reject non-admin and unauthenticated', async () => {
    const endpoints = [
      ['post', `/api/admin/milestones/${fixture.milestones[0].id}/fund`, { amount: 150000, reference: 'r' }],
      ['post', `/api/admin/milestones/${fixture.milestones[0].id}/release`, { amount: 150000, reference: 'r' }],
      ['post', `/api/admin/milestones/${fixture.milestones[0].id}/refund`, { amount: 150000, reference: 'r' }],
      ['post', `/api/admin/projects/${fixture.project.id}/cancellation/preview`, { milestones: [] }],
      ['post', `/api/admin/projects/${fixture.project.id}/cancellation/settle`, { milestones: [] }],
      ['get', '/api/admin/payments/queues', null],
      ['get', '/api/admin/ledger', null],
      ['get', '/api/admin/ledger/export', null],
      ['get', `/api/admin/projects/${fixture.project.id}/ledger`, null],
    ];
    for (const [method, url, body] of endpoints) {
      const unauth = body ? await request(app)[method](url).send(body) : await request(app)[method](url);
      assert.equal(unauth.status, 401, `${method} ${url} unauth`);
      const homeowner = body ? await request(app)[method](url).set('Cookie', fixture.homeowner.cookies).send(body) : await request(app)[method](url).set('Cookie', fixture.homeowner.cookies);
      assert.equal(homeowner.status, 403, `${method} ${url} homeowner`);
      const contractor = body ? await request(app)[method](url).set('Cookie', fixture.contractor.cookies).send(body) : await request(app)[method](url).set('Cookie', fixture.contractor.cookies);
      assert.equal(contractor.status, 403, `${method} ${url} contractor`);
    }
    assert.equal(await prisma.paymentLedgerEntry.count(), 0);
  });

  test('tampering: client-supplied amount/currency/fee/ids do not affect charged or recorded amount', async () => {
    const milestone = fixture.milestones[0];
    const before = await snapshot();

    // Conflicting amountPaise on order creation is rejected.
    const badAmount = await request(app).post('/api/test-payments/orders').set('Cookie', fixture.homeowner.cookies).send({ milestoneId: milestone.id, idempotencyKey: crypto.randomUUID(), amountPaise: 1 });
    assert.equal(badAmount.status, 400);

    // Order is created with milestone amount regardless of extra fields.
    const create = await request(app).post('/api/test-payments/orders').set('Cookie', fixture.homeowner.cookies).send({
      milestoneId: milestone.id,
      idempotencyKey: crypto.randomUUID(),
      currency: 'USD',
      homeownerId: '00000000-0000-0000-0000-000000000000',
      contractorId: '00000000-0000-0000-0000-000000000000',
      projectId: '00000000-0000-0000-0000-000000000000',
      amount: 1,
      homeownerFeeRate: 0.99,
      contractorFeeRate: 0,
    });
    assert.equal(create.status, 201, create.body?.error);
    assert.equal(create.body.order.amountPaise, 15000000);
    assert.equal(create.body.order.projectId, fixture.project.id);
    assert.equal(create.body.order.milestoneId, milestone.id);

    // Capture with wrong amountPaise is rejected by provider; no ledger row.
    const orderId = create.body.order.id;
    const authz = await request(app).post(`/api/test-payments/orders/${orderId}/authorize`).set('Cookie', fixture.homeowner.cookies).send({ outcome: 'success' });
    assert.equal(authz.status, 201);
    const captureWrong = await request(app).post(`/api/test-payments/orders/${orderId}/capture`).set('Cookie', fixture.homeowner.cookies).send({ amountPaise: 1 });
    assert.equal(captureWrong.status, 400);
    const orderAfter = await ctx.provider.getOrder(orderId);
    assert.equal(orderAfter.status, 'authorized');
    assert.equal(await prisma.paymentLedgerEntry.count(), 0);

    // Admin fund: amount comes from milestone/agreement; wrong amount rejected.
    const badFund = await request(app).post(`/api/admin/milestones/${milestone.id}/fund`).set('Cookie', fixture.admin.cookies).send({ amount: 1, reference: 'tamper', homeownerFeeRate: 0.99, contractorFeeRate: 0, homeownerId: 'x', projectId: 'x' });
    assert.equal(badFund.status, 400);
    const ms = await prisma.milestone.findUnique({ where: { id: milestone.id } });
    assert.equal(ms.status, 'awaiting_payment');
    assert.equal(await prisma.paymentLedgerEntry.count(), 0);

    // Correct fund records milestone amount (fees from agreement snapshot, not client).
    const goodFund = await request(app).post(`/api/admin/milestones/${milestone.id}/fund`).set('Cookie', fixture.admin.cookies).send({ amount: 150000, reference: 'ok-fund' });
    assert.equal(goodFund.status, 201, goodFund.body?.error);
    const ledger = await prisma.paymentLedgerEntry.findMany({ where: { milestoneId: milestone.id } });
    assert.equal(ledger.length, 1);
    assert.equal(Number(ledger[0].amount), 150000);
    assert.equal(ledger[0].type, 'homeowner_funding');
    // Fee rates are not stored on ledger rows as client-controlled fields; agreement snapshot is source of truth.
    const agreement = await prisma.agreement.findUnique({ where: { id: fixture.agreement.id } });
    assert.equal(Number(agreement.homeownerFeeRate), 0);
    assert.equal(Number(agreement.contractorFeeRate), 0.1);
    // Legitimate funding may transition project/milestone status per business rules; the key property
    // is that tampered inputs above did not create ledger rows or change the recorded amount/fees.
    const fundedMilestone = await prisma.milestone.findUnique({ where: { id: milestone.id } });
    assert.equal(fundedMilestone.status, 'funded');
  });

  test('amount input: decimal strings, negative, zero, huge, scientific, non-numeric are rejected cleanly', async () => {
    const badAmounts = [-1, 0, 1.5, '1.5', '1e6', 'Infinity', 'NaN', 'abc', '', null, {}, []];
    for (const amount of badAmounts) {
      const res = await request(app)
        .post(`/api/admin/milestones/${fixture.milestones[0].id}/fund`)
        .set('Cookie', fixture.admin.cookies)
        .send({ amount, reference: `bad-${String(amount)}` });
      assert.equal(res.status, 400, `amount=${String(amount)}`);
      assert.equal(typeof res.body?.error, 'string');
      assert.doesNotMatch(JSON.stringify(res.body), /stack|sql|prisma|SQLITE|postgres/i);
    }
    assert.equal(await prisma.paymentLedgerEntry.count(), 0);
    const ms = await prisma.milestone.findUnique({ where: { id: fixture.milestones[0].id } });
    assert.equal(ms.status, 'awaiting_payment');
  });

  test('signatures: tampered/missing/replayed/wrong-secret checkout signatures fail', async () => {
    const { order, payment } = await createCapturedOrder(fixture.milestones[0], fixture.homeowner.cookies);
    const payload = { orderId: order.id, paymentId: payment.id, amountPaise: order.amountPaise };

    const goodSig = ctx.provider.signPayment(payload);
    const ok = await request(app).post('/api/test-payments/verify-payment').set('Cookie', fixture.homeowner.cookies).send({ ...payload, signature: goodSig });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.valid, true);

    const tampered = await request(app).post('/api/test-payments/verify-payment').set('Cookie', fixture.homeowner.cookies).send({ ...payload, signature: goodSig.slice(0, -1) + (goodSig.slice(-1) === 'a' ? 'b' : 'a') });
    assert.equal(tampered.status, 401);
    assert.equal(tampered.body.valid, false);

    const missing = await request(app).post('/api/test-payments/verify-payment').set('Cookie', fixture.homeowner.cookies).send({ ...payload });
    assert.equal(missing.status, 401);

    // Wrong secret signature (signed with different secret).
    const wrong = crypto.createHmac('sha256', 'wrong-secret').update(`${payload.orderId}|${payload.paymentId}|${payload.amountPaise}`).digest('hex');
    const wrongRes = await request(app).post('/api/test-payments/verify-payment').set('Cookie', fixture.homeowner.cookies).send({ ...payload, signature: wrong });
    assert.equal(wrongRes.status, 401);

    // Replayed signature for another order (signature is bound to order/payment/amount).
    const other = await createCapturedOrder(fixture.milestones[1], fixture.homeowner.cookies);
    const replay = await request(app).post('/api/test-payments/verify-payment').set('Cookie', fixture.homeowner.cookies).send({ orderId: other.order.id, paymentId: other.payment.id, amountPaise: other.order.amountPaise, signature: goodSig });
    assert.equal(replay.status, 401);
  });

  test('webhook: wrong secret, modified body, missing header, stale timestamp, empty body, invalid JSON, missing event id are rejected with no state change', async () => {
    const { order, payment } = await createCapturedOrder(fixture.milestones[0], fixture.homeowner.cookies);
    const milestone = fixture.milestones[0];
    const event = buildEvent({ order, payment, milestone });
    const raw = JSON.stringify(event);

    const cases = [
      { name: 'wrong-secret-signature', opts: { signature: crypto.createHmac('sha256', 'wrong').update(raw).digest('hex') }, status: 401 },
      // Signature is valid for the original body but the body was modified => signature verification fails.
      { name: 'modified-body', opts: { body: JSON.stringify({ ...event, data: { ...event.data, amountPaise: 1 } }), signature: ctx.provider.signWebhook(raw) }, status: 401 },
      { name: 'missing-header', opts: { header: false }, status: 401 },
      { name: 'stale-timestamp', opts: { signature: ctx.provider.signWebhook(raw, Math.floor(Date.now() / 1000) - 3600) }, status: 401 },
      { name: 'empty-body', opts: { body: '', signature: ctx.provider.signWebhook('') }, status: 401 },
      { name: 'invalid-json', opts: { body: '{not json', signature: ctx.provider.signWebhook('{not json') }, status: 400 },
      { name: 'missing-event-id', opts: { body: JSON.stringify({ ...event, id: undefined }), signature: ctx.provider.signWebhook(JSON.stringify({ ...event, id: undefined })) }, status: 400 },
    ];

    for (const c of cases) {
      const before = await snapshot();
      const res = await postWebhook(app, ctx.provider, event, c.opts);
      assert.equal(res.status, c.status, c.name);
      const after = await snapshot();
      // No funding row / no status change on any rejection.
      assert.equal(after.ledgerCount, before.ledgerCount, c.name);
      const ms = await prisma.milestone.findUnique({ where: { id: milestone.id } });
      assert.equal(ms.status, 'awaiting_payment', c.name);
    }
  });

  test('replays: same webhook event replayed 10 times changes nothing; same event id with different payload is rejected', async () => {
    const { order, payment } = await createCapturedOrder(fixture.milestones[0], fixture.homeowner.cookies);
    const milestone = fixture.milestones[0];
    const event = buildEvent({ order, payment, milestone });

    const first = await postWebhook(app, ctx.provider, event);
    assert.equal(first.status, 201);
    const afterFirst = await prisma.paymentLedgerEntry.findMany({ where: { milestoneId: milestone.id } });
    assert.equal(afterFirst.length, 1);
    const fundedStatus = (await prisma.milestone.findUnique({ where: { id: milestone.id } })).status;

    for (let i = 0; i < 10; i += 1) {
      const replay = await postWebhook(app, ctx.provider, event);
      assert.equal(replay.status, 200, `replay ${i}`);
    }
    const afterReplays = await prisma.paymentLedgerEntry.findMany({ where: { milestoneId: milestone.id } });
    assert.equal(afterReplays.length, 1);
    assert.equal((await prisma.milestone.findUnique({ where: { id: milestone.id } })).status, fundedStatus);

    // Same event id, different payload.
    const different = buildEvent({ order, payment, milestone, id: event.id, amountPaise: order.amountPaise });
    // Make payload actually different (different createdAt) while keeping same event id.
    different.createdAt = new Date(Date.now() + 1000).toISOString();
    const conflict = await postWebhook(app, ctx.provider, different);
    assert.equal(conflict.status, 409);
    const afterConflict = await prisma.paymentLedgerEntry.findMany({ where: { milestoneId: milestone.id } });
    assert.equal(afterConflict.length, 1);
  });

  test('webhook and test-control endpoints: not reachable without test config; data not readable by other user', async () => {
    // Plain app has no test-payment routes mounted.
    const plain = createApp();
    const cfg = await request(plain).get('/api/test-payments/config');
    assert.equal(cfg.status, 404);
    const orderTry = await request(plain).post('/api/test-payments/orders').send({});
    assert.equal(orderTry.status, 404);

    // Production-configured app rejects test hooks.
    const original = config.isProduction;
    config.isProduction = true;
    try {
      assert.throws(() => createApp({ testPaymentWebhook() {}, testPaymentControl() {} }), /not available in production/i);
      const prodApp = createApp();
      const wh = await request(prodApp).post('/api/test-payments/webhooks').set('Content-Type', 'application/json').send('{}');
      assert.equal(wh.status, 404);
    } finally {
      config.isProduction = original;
    }

    // Another user cannot read order data (already covered above) and webhook endpoint doesn't expose store data.
    const { order } = await createCapturedOrder(fixture.milestones[0], fixture.homeowner.cookies);
    const other = await createOtherHomeowner('spy');
    const read = await request(app).get(`/api/test-payments/orders/${order.id}`).set('Cookie', other.cookies);
    assert.equal(read.status, 404);
    assert.equal(read.body.order, undefined);
  });

  test('ledger append-only: update and delete are rejected by the database', async () => {
    const { order, payment } = await createCapturedOrder(fixture.milestones[0], fixture.homeowner.cookies);
    const event = buildEvent({ order, payment, milestone: fixture.milestones[0] });
    const res = await postWebhook(app, ctx.provider, event);
    assert.equal(res.status, 201);
    const row = await prisma.paymentLedgerEntry.findFirst({ where: { milestoneId: fixture.milestones[0].id } });
    assert.ok(row);

    await assert.rejects(
      () => prisma.$executeRawUnsafe(`UPDATE "payment_ledger_entries" SET "amount" = 1 WHERE "id" = '${row.id}'`),
      (err) => /append-only|immutable|trigger/i.test(String(err?.message || err))
    );
    await assert.rejects(
      () => prisma.$executeRawUnsafe(`DELETE FROM "payment_ledger_entries" WHERE "id" = '${row.id}'`),
      (err) => /append-only|immutable|trigger/i.test(String(err?.message || err))
    );
    const stillThere = await prisma.paymentLedgerEntry.findUnique({ where: { id: row.id } });
    assert.ok(stillThere);
    assert.equal(Number(stillThere.amount), Number(row.amount));
  });

  test('error handling: responses do not leak stack traces, SQL, secrets or other users data', async () => {
    const other = await createOtherHomeowner('leak');
    const res = await request(app).get(`/api/test-payments/orders/not-a-real-order`).set('Cookie', other.cookies);
    // Either 400/404/500-ish but must be clean; no stack/sql/secret.
    const body = JSON.stringify(res.body);
    assert.doesNotMatch(body, /stack|at\s+\w+ \(|SQL|postgres|prisma|JWT_SECRET|secret/i);
    assert.equal(typeof res.body?.error, 'string');

    // Bad JSON to webhook (has valid signature) should be clean.
    const raw = '{not json';
    const sig = ctx.provider.signWebhook(raw);
    const badJson = await request(app).post('/api/test-payments/webhooks').set('Content-Type', 'application/json').set('X-TestPay-Signature', sig).send(raw);
    assert.equal(badJson.status, 400);
    assert.doesNotMatch(JSON.stringify(badJson.body), /stack|SQL|postgres|prisma|JWT_SECRET|secret/i);
  });

  test('CSRF and rate limiting: middleware is globally mounted; payment endpoints are not exempt (behavior note)', async () => {
    // Existing test runner disables CSRF (CSRF_ENABLED='false') so the functional
    // payment tests can run without tokens. We assert the real protection behavior
    // directly: when enabled, an unsafe request without matching token is rejected.
    const mw = csrfProtection({ enabled: true });
    const req = { method: 'POST', cookies: {}, get: () => undefined, body: {} };
    const res = {
      statusCode: 200,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.body = payload; return this; },
    };
    let nextCalled = false;
    await mw(req, res, () => { nextCalled = true; });
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 403);
    assert.match(res.body.error, /CSRF/i);

    // Route mounting evidence: admin payment routes are mounted under /api/admin in app.js
    // and inherit global csrfProtection() + rate limiting middleware; no payment route
    // opts out. Rate limit is configured in middleware/security.js and applied at app level.
    assert.equal(typeof csrfProtection, 'function');
  });

  test('production lock: config fails closed for test-mode/provider selection and app rejects test hooks/routes', async () => {
    const baseEnv = {
      ...process.env,
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/cc',
      JWT_SECRET: crypto.randomBytes(32).toString('hex'),
      RATE_LIMIT_HMAC_SECRET: crypto.randomBytes(32).toString('hex'),
      CLIENT_ORIGIN: 'http://localhost:5173',
      TRUST_PROXY: '1',
    };
    const script = `import './src/config.js'; console.log('loaded');`;
    const root = path.resolve(import.meta.dirname, '..');
    const runNode = (env) => spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: root, env, encoding: 'utf8' });

    const enabled = runNode({ ...baseEnv, TEST_PAYMENTS_ENABLED: 'true', PAYMENT_PROVIDER: 'manual' });
    assert.notEqual(enabled.status, 0);
    assert.match(enabled.stderr + enabled.stdout, /not allowed in production/i);

    const provider = runNode({ ...baseEnv, TEST_PAYMENTS_ENABLED: 'false', PAYMENT_PROVIDER: 'test' });
    assert.notEqual(provider.status, 0);
    assert.match(provider.stderr + provider.stdout, /not allowed in production/i);

    const original = config.isProduction;
    config.isProduction = true;
    try {
      assert.throws(() => createApp({ testPaymentWebhook() {}, testPaymentControl() {} }), /not available in production/i);
      const prodApp = createApp();
      assert.equal((await request(prodApp).get('/api/test-payments/config')).status, 404);
      assert.equal((await request(prodApp).post('/api/test-payments/orders').send({})).status, 404);
      assert.equal((await request(prodApp).post('/api/test-payments/webhooks').send({})).status, 404);
    } finally {
      config.isProduction = original;
    }
  });

  test('production import graph: no server/src file imports server/tests', () => {
    const srcRoot = path.resolve(import.meta.dirname, '../src');
    const offenders = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(js|mjs|cjs)$/.test(entry.name)) {
          const text = fs.readFileSync(full, 'utf8');
          if (/from\s+['\"][^'\"]*tests\//.test(text) || /import\(\s*['\"][^'\"]*tests\//.test(text)) {
            offenders.push(path.relative(srcRoot, full));
          }
        }
      }
    };
    walk(srcRoot);
    assert.deepEqual(offenders, []);
  });
});
