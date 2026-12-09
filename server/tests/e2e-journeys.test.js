import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { createAdmin, createHomeowner, resetDb, tinyPng } from './helpers.js';

const password = 'TestPassword123!';

function expectStatus(response, status) {
  assert.equal(response.status, status, `${response.body?.error || ''} ${response.text || ''}`);
  return response.body;
}

async function login(email) {
  const response = await request(app).post('/api/auth/login').send({ email, password });
  expectStatus(response, 200);
  assert.equal(response.body.email, email);
  return response.headers['set-cookie'];
}

async function createContractorActor(email, businessName, overrides = {}) {
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await bcrypt.hash(password, 12),
      role: 'contractor',
      status: 'active',
      name: businessName,
    },
  });
  const profile = await prisma.contractorProfile.create({
    data: {
      userId: user.id,
      businessName,
      areasServed: ['Test Area'],
      specialities: ['Modular kitchens'],
      yearsWorking: 4,
      teamSize: 6,
      approvalStatus: 'approved',
      verificationLevel: 1,
      status: 'active',
      phone: '9000000000',
      upiId: 'contractor@upi',
      idProofUrl: 'private-uploads/id-proof.png',
      references: ['Reference A'],
      approvedSnapshot: { businessName, areasServed: ['Test Area'], specialities: ['Modular kitchens'] },
      ...overrides,
    },
  });
  return { user, profile, cookies: await login(email) };
}

async function journeyFixture({
  prefix = 'e2e',
  approvalStatus = 'approved',
  verificationLevel = 1,
  milestoneStatus = 'pending',
} = {}) {
  const admin = await createAdmin({ email: `${prefix}-admin@test.local` });
  const homeowner = await createHomeowner({ email: `${prefix}-homeowner@test.local`, name: `${prefix} homeowner` });
  const contractor = await createContractorActor(
    `${prefix}-contractor@test.local`,
    `${prefix} Interiors`,
    { approvalStatus, verificationLevel, status: approvalStatus === 'approved' ? 'active' : 'inactive' }
  );
  const stamp = new Date();

  const brief = await prisma.brief.create({
    data: {
      homeownerId: homeowner.user.id,
      title: `${prefix} kitchen project`,
      status: 'closed',
      submittedAt: stamp,
      closedAt: stamp,
    },
  });
  const scope = await prisma.briefScope.create({
    data: { briefId: brief.id, version: 1, status: 'ready', readySnapshot: { title: 'Approved scope' } },
  });
  const quote = await prisma.quote.create({
    data: {
      briefId: brief.id,
      contractorId: contractor.profile.id,
      scopeVersionId: scope.id,
      amount: 200000,
      labourCost: 80000,
      materialCost: 120000,
      scope: 'Approved work',
      proposedStages: [{ name: 'Stage one', sequence: 1, amount: 200000 }],
      approvalStatus: 'approved',
      submittedAt: stamp,
      reviewedAt: stamp,
      approvedSnapshot: { amount: 200000, proposedStages: [{ name: 'Stage one', sequence: 1, amount: 200000 }] },
    },
  });
  const project = await prisma.project.create({
    data: {
      briefId: brief.id,
      quoteId: quote.id,
      contractorId: contractor.profile.id,
      homeownerId: homeowner.user.id,
      status: 'active',
    },
  });
  const milestone = await prisma.milestone.create({
    data: {
      projectId: project.id,
      title: 'Stage one',
      sequence: 1,
      amount: 200000,
      status: milestoneStatus,
    },
  });
  await prisma.agreement.create({
    data: {
      briefId: brief.id,
      quoteId: quote.id,
      projectId: project.id,
      version: 1,
      homeownerId: homeowner.user.id,
      contractorId: contractor.user.id,
      agreedAmount: 200000,
      stageSnapshot: [{ name: 'Stage one', sequence: 1, amount: 200000 }],
      status: 'accepted',
      acceptedAt: stamp,
      homeownerAcceptedAt: stamp,
      contractorAcceptedAt: stamp,
      homeownerFeeRate: 0.05,
      contractorFeeRate: 0.1,
      feeTerms: 'Proposed homeowner fee: 5%. Proposed contractor fee: 10%.',
    },
  });
  await prisma.brief.update({ where: { id: brief.id }, data: { selectedQuoteId: quote.id } });

  if (['submitted', 'approved'].includes(milestoneStatus)) {
    await prisma.milestoneProof.create({
      data: {
        milestoneId: milestone.id,
        uploadedById: contractor.user.id,
        storagePath: 'private-uploads/e2e-proof.png',
        mimeType: 'image/png',
        size: 10,
        caption: 'Synthetic proof metadata',
      },
    });
  }

  return { admin, homeowner, contractor, brief, quote, project, milestone };
}

beforeEach(async () => {
  await resetDb();
});

describe('isolated synthetic E2E journeys', () => {
  test('homeowner journey: review, save, message, approve, record and verify payments', async () => {
    const fixture = await journeyFixture({ prefix: 'e2e-home', milestoneStatus: 'submitted' });

    const dashboard = expectStatus(
      await request(app).get('/api/homeowner/dashboard').set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(dashboard.activeProjects.count, 1);
    assert.equal(dashboard.activeProjects.items[0].id, fixture.project.id);
    assert.equal(dashboard.awaitingAction.count, 1);

    const detail = expectStatus(
      await request(app).get(`/api/homeowner/projects/${fixture.project.id}/detail`).set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(detail.project.id, fixture.project.id);
    assert.equal(detail.agreement.feeSnapshot?.homeownerFeeRate || detail.agreement.homeownerFeeRate, 0.05);

    expectStatus(
      await request(app)
        .post(`/api/homeowner/saved-contractors/${fixture.contractor.profile.id}`)
        .set('Cookie', fixture.homeowner.cookies),
      200
    );
    const saved = expectStatus(
      await request(app).get('/api/homeowner/saved-contractors').set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(saved.contractors.length, 1);

    const thread = expectStatus(
      await request(app)
        .post('/api/homeowner/messages')
        .set('Cookie', fixture.homeowner.cookies)
        .send({
          contractorId: fixture.contractor.profile.id,
          projectId: fixture.project.id,
          subject: 'Start date',
          body: 'Please confirm the start date.',
        }),
      201
    );
    expectStatus(
      await request(app)
        .post(`/api/homeowner/messages/${thread.thread.id}`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ body: 'Thank you.' }),
      201
    );

    // Company-collected flow: admin records funding, then the milestone can be approved and released.
    await prisma.milestone.update({ where: { id: fixture.milestone.id }, data: { status: 'awaiting_payment' } });
    expectStatus(
      await request(app)
        .post(`/api/admin/milestones/${fixture.milestone.id}/fund`)
        .set('Cookie', fixture.admin.cookies)
        .send({ amount: 200000, reference: 'UPI-E2E-HOME-001', note: 'received' }),
      201
    );
    expectStatus(
      await request(app)
        .post(`/api/contractor/milestones/${fixture.milestone.id}/start`)
        .set('Cookie', fixture.contractor.cookies)
        .send({ reason: 'Synthetic start' }),
      200
    );
    expectStatus(
      await request(app)
        .post(`/api/contractor/milestones/${fixture.milestone.id}/submit`)
        .set('Cookie', fixture.contractor.cookies)
        .send({ reason: 'Synthetic submit' }),
      200
    );
    const approved = expectStatus(
      await request(app)
        .post(`/api/homeowner/milestones/${fixture.milestone.id}/approve`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ reason: 'Synthetic acceptance' }),
      200
    );
    assert.equal(approved.milestone.status, 'approved');
    expectStatus(
      await request(app)
        .post(`/api/admin/milestones/${fixture.milestone.id}/release`)
        .set('Cookie', fixture.admin.cookies)
        .send({ amount: 180000, reference: 'REL-E2E-HOME-001' }),
      201
    );

    const ledger = expectStatus(
      await request(app).get(`/api/homeowner/projects/${fixture.project.id}/ledger`).set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(ledger.entries.length, 3);
  });

  test('contractor journey: view project, start work, upload proof and submit milestone', async () => {
    const fixture = await journeyFixture({ prefix: 'e2e-contractor' });

    const projects = expectStatus(
      await request(app).get('/api/contractor/projects').set('Cookie', fixture.contractor.cookies),
      200
    );
    assert.equal(projects.projects.length, 1);
    assert.equal(projects.projects[0].id, fixture.project.id);

    expectStatus(
      await request(app)
        .post(`/api/admin/milestones/${fixture.milestone.id}/fund`)
        .set('Cookie', fixture.admin.cookies)
        .send({ amount: 200000, reference: 'UPI-E2E-CON-001', note: 'received' }),
      201
    );

    const started = expectStatus(
      await request(app)
        .post(`/api/contractor/milestones/${fixture.milestone.id}/start`)
        .set('Cookie', fixture.contractor.cookies)
        .send({ reason: 'Synthetic start' }),
      200
    );
    assert.equal(started.milestone.status, 'in_progress');

    const proof = expectStatus(
      await request(app)
        .post(`/api/contractor/milestones/${fixture.milestone.id}/proof`)
        .set('Cookie', fixture.contractor.cookies)
        .field('caption', 'Synthetic proof')
        .attach('photo', tinyPng, { filename: 'e2e-proof.png', contentType: 'image/png' }),
      201
    );
    assert.equal(proof.proof.mimeType, 'image/webp');
    assert.equal(proof.proof.storagePath, undefined);

    const submitted = expectStatus(
      await request(app)
        .post(`/api/contractor/milestones/${fixture.milestone.id}/submit`)
        .set('Cookie', fixture.contractor.cookies)
        .send({}),
      200
    );
    assert.equal(submitted.milestone.status, 'completed_pending_approval');

    const payments = expectStatus(
      await request(app).get('/api/contractor/payments').set('Cookie', fixture.contractor.cookies),
      200
    );
    assert.deepEqual(payments.payments, []);
  });

  test('admin journey: verify contractor, resolve issue and review financial reports', async () => {
    const fixture = await journeyFixture({
      prefix: 'e2e-admin',
      approvalStatus: 'pending',
      verificationLevel: 0,
    });

    const dashboard = expectStatus(
      await request(app).get('/api/admin/dashboard').set('Cookie', fixture.admin.cookies),
      200
    );
    assert.equal(dashboard.pendingContractorVerification, 1);

    const queue = expectStatus(
      await request(app).get('/api/admin/verification/contractors').set('Cookie', fixture.admin.cookies),
      200
    );
    assert.equal(queue.contractors.length, 1);

    const decision = expectStatus(
      await request(app)
        .post(`/api/admin/verification/contractors/${fixture.contractor.profile.id}`)
        .set('Cookie', fixture.admin.cookies)
        .send({ level: 2, decision: 'approved', checklist: { identity: true }, notes: 'Synthetic approval' }),
      200
    );
    assert.ok(decision);

    const history = expectStatus(
      await request(app)
        .get(`/api/admin/verification/${fixture.contractor.profile.id}/history`)
        .set('Cookie', fixture.admin.cookies),
      200
    );
    assert.ok(Array.isArray(history.history || history.items || history));

    const issue = expectStatus(
      await request(app)
        .post(`/api/contractor/projects/${fixture.project.id}/issues`)
        .set('Cookie', fixture.contractor.cookies)
        .send({ title: 'Synthetic issue', description: 'Testing admin resolution' }),
      201
    );
    const resolved = expectStatus(
      await request(app)
        .post(`/api/admin/issues/${issue.issue.id}/decision`)
        .set('Cookie', fixture.admin.cookies)
        .send({ decision: 'fix_recheck', reason: 'Synthetic admin decision' }),
      200
    );
    assert.equal(resolved.issue.status, 'in_progress');

    const payments = expectStatus(
      await request(app).get('/api/admin/payments').set('Cookie', fixture.admin.cookies),
      200
    );
    const fees = expectStatus(
      await request(app).get('/api/admin/fees').set('Cookie', fixture.admin.cookies),
      200
    );
    assert.deepEqual(payments.payments, []);
    assert.deepEqual(fees.fees, []);
  });
});
