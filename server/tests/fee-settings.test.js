import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { createAdmin, createHomeowner, resetDb } from './helpers.js';
import bcrypt from 'bcryptjs';

const password = 'TestPassword123!';

function expectStatus(response, status) {
  assert.equal(response.status, status, `${response.body?.error || ''} ${response.text || ''}`);
  return response.body;
}

async function login(email) {
  const response = await request(app).post('/api/auth/login').send({ email, password });
  expectStatus(response, 200);
  return response.headers['set-cookie'];
}

async function createContractorActor(email, businessName) {
  const user = await prisma.user.create({
    data: { email, passwordHash: await bcrypt.hash(password, 12), role: 'contractor', status: 'active', name: businessName },
  });
  const profile = await prisma.contractorProfile.create({
    data: {
      userId: user.id,
      businessName,
      areasServed: ['Test Area'],
      specialities: ['Modular kitchens'],
      yearsWorking: 4,
      teamSize: 6,
      status: 'active',
      approvalStatus: 'approved',
      verificationLevel: 1,
      phone: '9000000000',
      upiId: 'contractor@upi',
      approvedSnapshot: { businessName, areasServed: ['Test Area'], specialities: ['Modular kitchens'], yearsWorking: 4, teamSize: 6 },
    },
  });
  return { user, profile, cookies: await login(email) };
}

async function createQuoteFlow(prefix, { admin, homeowner, contractor }) {
  const stamp = new Date();
  const brief = await prisma.brief.create({
    data: { homeownerId: homeowner.user.id, title: `${prefix} project`, status: 'closed', submittedAt: stamp, closedAt: stamp },
  });
  const scope = await prisma.briefScope.create({
    data: { briefId: brief.id, version: 1, status: 'ready', readySnapshot: { title: 'Approved scope' } },
  });
  const quote = await prisma.quote.create({
    data: {
      briefId: brief.id,
      contractorId: contractor.profile.id,
      scopeVersionId: scope.id,
      amount: 100000,
      labourCost: 40000,
      materialCost: 60000,
      scope: 'Approved work',
      proposedStages: [{ name: 'Stage one', sequence: 1, amount: 100000 }],
      approvalStatus: 'approved',
      submittedAt: stamp,
      reviewedAt: stamp,
      approvedSnapshot: { amount: 100000, proposedStages: [{ name: 'Stage one', sequence: 1, amount: 100000 }] },
    },
  });
  return { brief, quote, scope, stamp };
}

beforeEach(async () => { await resetDb(); });

describe('configurable platform fee rates', () => {
  test('defaults, admin-only updates, validation, and audit entries', async () => {
    const admin = await createAdmin({ email: 'fee-admin@test.local' });
    const homeowner = await createHomeowner({ email: 'fee-homeowner@test.local' });

    const settings = expectStatus(await request(app).get('/api/admin/settings').set('Cookie', admin.cookies), 200);
    const byKey = Object.fromEntries(settings.settings.map((s) => [s.key, s]));
    assert.equal(byKey.homeownerFeeRate.value, 0);
    assert.equal(byKey.contractorFeeRate.value, 0.1);
    assert.equal(byKey.homeownerFeeRate.source, 'default');
    assert.equal(byKey.contractorFeeRate.source, 'default');

    expectStatus(await request(app).put('/api/admin/settings').set('Cookie', homeowner.cookies).send({ settings: [{ key: 'homeownerFeeRate', value: 0.02 }] }), 403);

    for (const bad of [-0.01, 0.301, 0.12345]) {
      expectStatus(await request(app).put('/api/admin/settings').set('Cookie', admin.cookies).send({ settings: [{ key: 'homeownerFeeRate', value: bad }] }), 400);
    }

    const updated = expectStatus(await request(app).put('/api/admin/settings').set('Cookie', admin.cookies).send({
      settings: [
        { key: 'homeownerFeeRate', value: 0.025 },
        { key: 'contractorFeeRate', value: 0.12 },
      ],
    }), 200);
    assert.deepEqual(updated.settings.map((s) => [s.key, s.value]).sort(), [['contractorFeeRate', 0.12], ['homeownerFeeRate', 0.025]]);

    const logs = expectStatus(await request(app).get('/api/admin/audit-logs').query({ action: 'settings.updated', targetType: 'platform_setting' }).set('Cookie', admin.cookies), 200);
    const homeownerLog = logs.items.find((i) => i.after?.key === 'homeownerFeeRate');
    const contractorLog = logs.items.find((i) => i.after?.key === 'contractorFeeRate');
    assert.ok(homeownerLog);
    assert.equal(homeownerLog.before?.value ?? 0, 0);
    assert.equal(homeownerLog.after.value, 0.025);
    assert.equal(homeownerLog.actorId, admin.user.id);
    assert.ok(homeownerLog.createdAt);
    assert.ok(contractorLog);
    assert.equal(contractorLog.before?.value ?? 0.1, 0.1);
    assert.equal(contractorLog.after.value, 0.12);
  });

  test('new agreement snapshots current rates; old agreements keep old rates; amendment keeps rates unless admin sets them', async () => {
    const admin = await createAdmin({ email: 'snap-admin@test.local' });
    const homeowner = await createHomeowner({ email: 'snap-homeowner@test.local', name: 'Snap Owner' });
    const contractor = await createContractorActor('snap-contractor@test.local', 'Snap Interiors');
    const { quote } = await createQuoteFlow('snap', { admin, homeowner, contractor });

    // existing agreement stored at old 5/10 rates (must never be rewritten)
    const oldAgreement = await prisma.agreement.create({
      data: {
        briefId: quote.briefId, quoteId: quote.id, version: 1, homeownerId: homeowner.user.id, contractorId: contractor.user.id,
        agreedAmount: 100000, status: 'cancelled', homeownerFeeRate: 0.05, contractorFeeRate: 0.1,
        feeTerms: 'Proposed homeowner fee: 5%. Proposed contractor fee: 10%.',
      },
    });

    // change live rates before creating a NEW agreement via quote selection
    expectStatus(await request(app).put('/api/admin/settings').set('Cookie', admin.cookies).send({ settings: [{ key: 'homeownerFeeRate', value: 0 }, { key: 'contractorFeeRate', value: 0.08 }] }), 200);

    const { quote: freshQuote } = await createQuoteFlow('snap2', { admin, homeowner, contractor });
    const selected = expectStatus(await request(app).post(`/api/homeowner/quotes/${freshQuote.id}/select`).set('Cookie', homeowner.cookies).send({ reason: 'Selected' }), 200);
    assert.equal(Number(selected.agreement.homeownerFeeRate), 0);
    assert.equal(Number(selected.agreement.contractorFeeRate), 0.08);
    assert.match(selected.agreement.feeTerms, /No platform fee applies to the homeowner/);
    assert.match(selected.agreement.feeTerms, /8%/);

    const unchanged = await prisma.agreement.findUnique({ where: { id: oldAgreement.id } });
    assert.equal(Number(unchanged.homeownerFeeRate), 0.05);
    assert.equal(Number(unchanged.contractorFeeRate), 0.1);

    // amendment by homeowner keeps original agreement rates
    const amended = expectStatus(await request(app).post(`/api/homeowner/agreements/${selected.agreement.id}/amend`).set('Cookie', homeowner.cookies).send({ reason: 'Timeline update', timeline: '45 days' }), 201);
    assert.equal(Number(amended.agreement.homeownerFeeRate), 0);
    assert.equal(Number(amended.agreement.contractorFeeRate), 0.08);
    assert.equal(amended.agreement.timeline, '45 days');

    // admin explicit rate override on amendment requires audit
    const adminAmended = expectStatus(await request(app).post(`/api/admin/agreements/${amended.agreement.id}/amend`).set('Cookie', admin.cookies).send({ reason: 'Admin rate correction', homeownerFeeRate: 0.01, contractorFeeRate: 0.09 }), 201);
    assert.equal(Number(adminAmended.agreement.homeownerFeeRate), 0.01);
    assert.equal(Number(adminAmended.agreement.contractorFeeRate), 0.09);

    const rateAudit = expectStatus(await request(app).get('/api/admin/audit-logs').query({ action: 'agreement.fee_rates_set', targetType: 'agreement' }).set('Cookie', admin.cookies), 200);
    const explicit = rateAudit.items.find((i) => i.targetId === adminAmended.agreement.id);
    assert.ok(explicit);
    assert.equal(explicit.before.homeownerFeeRate, 0);
    assert.equal(explicit.after.homeownerFeeRate, 0.01);
    assert.equal(explicit.after.contractorFeeRate, 0.09);
    assert.equal(explicit.actorId, admin.user.id);
  });

  test('payment and report totals use snapshot rates with a zero homeowner fee', async () => {
    const admin = await createAdmin({ email: 'zero-admin@test.local' });
    const homeowner = await createHomeowner({ email: 'zero-homeowner@test.local', name: 'Zero Owner' });
    const contractor = await createContractorActor('zero-contractor@test.local', 'Zero Interiors');
    const { quote } = await createQuoteFlow('zero', { admin, homeowner, contractor });

    const selected = expectStatus(await request(app).post(`/api/homeowner/quotes/${quote.id}/select`).set('Cookie', homeowner.cookies).send({ reason: 'Selected' }), 200);
    assert.equal(Number(selected.agreement.homeownerFeeRate), 0);
    assert.equal(Number(selected.agreement.contractorFeeRate), 0.1);

    // live settings change after agreement creation must not affect payment calculation
    expectStatus(await request(app).put('/api/admin/settings').set('Cookie', admin.cookies).send({ settings: [{ key: 'homeownerFeeRate', value: 0.2 }, { key: 'contractorFeeRate', value: 0.2 }] }), 200);

    const project = await prisma.project.create({
      data: { briefId: quote.briefId, quoteId: quote.id, contractorId: contractor.profile.id, homeownerId: homeowner.user.id, status: 'planning' },
    });
    const milestone = await prisma.milestone.create({
      data: { projectId: project.id, title: 'Stage', sequence: 1, amount: 100000, status: 'awaiting_payment' },
    });
    await prisma.agreement.update({ where: { id: selected.agreement.id }, data: { projectId: project.id, status: 'accepted', acceptedAt: new Date(), homeownerAcceptedAt: new Date(), contractorAcceptedAt: new Date() } });

    expectStatus(await request(app).post(`/api/admin/milestones/${milestone.id}/fund`).set('Cookie', admin.cookies).send({ amount: 100000, reference: 'FUND-ZERO-001', note: 'test' }), 201);
    expectStatus(await request(app).post(`/api/contractor/milestones/${milestone.id}/start`).set('Cookie', contractor.cookies).send({ reason: 'start' }), 200);
    await prisma.milestoneProof.create({ data: { milestoneId: milestone.id, uploadedById: contractor.id, storagePath: 'private/test.png', mimeType: 'image/png', size: 10, caption: 'p' } });
    expectStatus(await request(app).post(`/api/contractor/milestones/${milestone.id}/submit`).set('Cookie', contractor.cookies).send({ reason: 'done' }), 200);
    expectStatus(await request(app).post(`/api/homeowner/milestones/${milestone.id}/approve`).set('Cookie', homeowner.cookies).send({ reason: 'ok' }), 200);
    const released = expectStatus(await request(app).post(`/api/admin/milestones/${milestone.id}/release`).set('Cookie', admin.cookies).send({ amount: 90000, reference: 'REL-ZERO-001' }), 201);
    assert.equal(released.milestone.status, 'released');
    const ledger = await prisma.paymentLedgerEntry.findMany({ where: { milestoneId: milestone.id }, orderBy: { createdAt: 'asc' } });
    const funding = ledger.find((e) => e.type === 'homeowner_funding');
    const fee = ledger.find((e) => e.type === 'contractor_fee');
    const payout = ledger.find((e) => e.type === 'contractor_release');
    assert.equal(Number(funding.amount), 100000);
    assert.equal(Number(fee.amount), 10000); // 10% contractor fee from snapshot
    assert.equal(Number(payout.amount), 90000);
    // homeowner fee is 0% in snapshot - no homeowner fee ledger row (no money moved); rate is enforced by snapshot
    assert.ok(!ledger.find((e) => e.type === 'homeowner_fee'));

    // Legacy fee report reads Fee rows only. The company-collected flow writes
    // ledger entries instead, so no legacy fee totals are created here.
    const report = expectStatus(await request(app).get('/api/admin/reports?report=fees').set('Cookie', admin.cookies), 200);
    assert.equal(report.totals.proposedAmount, 0);
    assert.equal(report.totals.recordedAmount, 0);
    assert.equal(report.byPayerRole.find((r) => r.payerRole === 'homeowner').proposedAmount, 0);
    assert.equal(report.byPayerRole.find((r) => r.payerRole === 'contractor').proposedAmount, 0);
  });
});
