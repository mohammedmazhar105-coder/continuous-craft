import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { app } from '../src/app.js';
import { config } from '../src/config.js';
import { prisma } from '../src/db.js';
import { createAdmin, createHomeowner, resetDb, tinyPng } from './helpers.js';

beforeEach(async () => {
  await resetDb();
});

const password = 'TestPassword123!';
const now = () => new Date();
const money = (value) => Number(value);

function expect(response, status) {
  assert.equal(response.status, status, `${response.body?.error || ''} ${response.text || ''}`);
  return response.body;
}

async function login(email) {
  const response = await request(app).post('/api/auth/login').send({ email, password });
  expect(response, 200);
  return response.headers['set-cookie'];
}

async function createContractorActor(email, businessName) {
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
      status: 'active',
      approvalStatus: 'approved',
      verificationLevel: 1,
      approvedSnapshot: { businessName, status: 'active' },
    },
  });
  return { user, profile, cookies: await login(email) };
}

async function projectFixture({
  homeownerEmail = 'phase5-homeowner@test.local',
  contractorEmail = 'phase5-contractor@test.local',
  milestoneStatuses = ['pending', 'approved'],
  projectStatus = 'planning',
  homeownerFeeRate = 0.05,
  contractorFeeRate = 0.10,
} = {}) {
  const admin = await createAdmin({ email: 'phase5-admin@test.local' });
  const homeowner = await createHomeowner({ email: homeownerEmail, name: 'Phase 5 Homeowner' });
  const contractor = await createContractorActor(contractorEmail, 'Phase 5 Interiors');
  const timestamp = now();

  const brief = await prisma.brief.create({
    data: {
      homeownerId: homeowner.user.id,
      title: 'Phase 5 project',
      status: 'closed',
      submittedAt: timestamp,
      closedAt: timestamp,
    },
  });
  const scope = await prisma.briefScope.create({
    data: {
      briefId: brief.id,
      version: 1,
      status: 'ready',
      readySnapshot: { title: 'Approved scope' },
    },
  });
  const quote = await prisma.quote.create({
    data: {
      briefId: brief.id,
      contractorId: contractor.profile.id,
      scopeVersionId: scope.id,
      amount: 300000,
      labourCost: 120000,
      materialCost: 180000,
      scope: 'Approved work',
      proposedStages: [
        { name: 'Stage one', sequence: 1, amount: 150000 },
        { name: 'Stage two', sequence: 2, amount: 150000 },
      ],
      approvalStatus: 'approved',
      submittedAt: timestamp,
      reviewedAt: timestamp,
      approvedSnapshot: { amount: 300000 },
    },
  });
  const project = await prisma.project.create({
    data: {
      briefId: brief.id,
      quoteId: quote.id,
      contractorId: contractor.profile.id,
      homeownerId: homeowner.user.id,
      status: projectStatus,
    },
  });
  const milestones = [];
  for (const [index, status] of milestoneStatuses.entries()) {
    milestones.push(
      await prisma.milestone.create({
        data: {
          projectId: project.id,
          title: `Stage ${index + 1}`,
          sequence: index + 1,
          amount: 150000,
          status,
        },
      })
    );
  }
  const agreement = await prisma.agreement.create({
    data: {
      briefId: brief.id,
      quoteId: quote.id,
      projectId: project.id,
      version: 1,
      homeownerId: homeowner.user.id,
      contractorId: contractor.user.id,
      agreedAmount: 300000,
      stageSnapshot: [
        { name: 'Stage one', sequence: 1, amount: 150000 },
        { name: 'Stage two', sequence: 2, amount: 150000 },
      ],
      status: 'accepted',
      acceptedAt: timestamp,
      homeownerAcceptedAt: timestamp,
      contractorAcceptedAt: timestamp,
      homeownerFeeRate,
      contractorFeeRate,
      feeTerms: 'Proposed homeowner fee: 5%. Proposed contractor fee: 10%.',
    },
  });
  await prisma.brief.update({
    where: { id: brief.id },
    data: { selectedQuoteId: quote.id },
  });

  return { admin, homeowner, contractor, brief, quote, scope, project, milestones, agreement };
}

async function uploadProof(fixture, milestoneId, cookies, filename = 'stage-proof.png') {
  return request(app)
    .post(`/api/contractor/milestones/${milestoneId}/proof`)
    .set('Cookie', cookies)
    .field('caption', 'Completed stage proof')
    .attach('photo', tinyPng, { filename, contentType: 'image/png' });
}

describe('Phase 5 project visibility', () => {
  test('projects are isolated by homeowner and contractor ownership', async () => {
    const fixture = await projectFixture();
    const otherHomeowner = await createHomeowner({ email: 'other-homeowner@test.local' });
    const otherContractor = await createContractorActor('other-contractor@test.local', 'Other Interiors');

    const ownerProjects = expect(
      await request(app).get('/api/homeowner/projects').set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(ownerProjects.projects.length, 1);
    assert.equal(ownerProjects.projects[0].id, fixture.project.id);
    assert.equal(ownerProjects.projects[0].feeSnapshot.homeownerFeeRate, 0.05);
    assert.equal(ownerProjects.projects[0].feeSnapshot.contractorFeeRate, 0.1);
    assert.match(ownerProjects.projects[0].feeSnapshot.feeTerms, /Proposed homeowner fee/i);

    const otherOwnerProjects = expect(
      await request(app).get('/api/homeowner/projects').set('Cookie', otherHomeowner.cookies),
      200
    );
    assert.equal(otherOwnerProjects.projects.length, 0);

    const contractorProjects = expect(
      await request(app).get('/api/contractor/projects').set('Cookie', fixture.contractor.cookies),
      200
    );
    assert.equal(contractorProjects.projects.length, 1);

    const otherContractorProjects = expect(
      await request(app).get('/api/contractor/projects').set('Cookie', otherContractor.cookies),
      200
    );
    assert.equal(otherContractorProjects.projects.length, 0);

    expect(
      await request(app)
        .get(`/api/homeowner/projects/${fixture.project.id}`)
        .set('Cookie', otherHomeowner.cookies),
      404
    );
    expect(
      await request(app)
        .get(`/api/contractor/projects/${fixture.project.id}`)
        .set('Cookie', otherContractor.cookies),
      404
    );
    expect(
      await request(app).get(`/api/admin/projects/${fixture.project.id}`).set('Cookie', fixture.admin.cookies),
      200
    );
    expect(await request(app).get('/api/homeowner/projects'), 401);
  });
});

describe('Phase 5 milestone lifecycle', () => {
  test('contractor submits proof and homeowner approves only after proof exists', async () => {
    const fixture = await projectFixture({ projectStatus: 'active' });
    const [milestone] = fixture.milestones;

    expect(
      await request(app).get(`/api/homeowner/projects/${fixture.project.id}`).set('Cookie', fixture.contractor.cookies),
      403
    );

    const started = expect(
      await request(app)
        .post(`/api/contractor/milestones/${milestone.id}/start`)
        .set('Cookie', fixture.contractor.cookies)
        .send({ reason: 'Work started' }),
      200
    );
    assert.equal(started.milestone.status, 'in_progress');

    expect(
      await request(app)
        .post(`/api/homeowner/milestones/${milestone.id}/approve`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({}),
      409
    );

    const uploaded = expect(await uploadProof(fixture, milestone.id, fixture.contractor.cookies), 201);
    assert.equal(uploaded.proof.mimeType, 'image/webp');
    assert.equal(uploaded.proof.storagePath, undefined);
    assert.equal(uploaded.proof.url, undefined);

    expect(
      await request(app)
        .post(`/api/contractor/milestones/${milestone.id}/start`)
        .set('Cookie', fixture.contractor.cookies)
        .send({}),
      409
    );

    const submitted = expect(
      await request(app)
        .post(`/api/contractor/milestones/${milestone.id}/submit`)
        .set('Cookie', fixture.contractor.cookies)
        .send({}),
      200
    );
    assert.equal(submitted.milestone.status, 'submitted');

    const approved = expect(
      await request(app)
        .post(`/api/homeowner/milestones/${milestone.id}/approve`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ reason: 'Stage accepted' }),
      200
    );
    assert.equal(approved.milestone.status, 'approved');

    const history = await prisma.statusHistory.findMany({
      where: { entityType: 'milestone', entityId: milestone.id },
      orderBy: { changedAt: 'asc' },
    });
    assert.deepEqual(
      history.map((entry) => entry.toStatus),
      ['in_progress', 'submitted', 'approved']
    );

    const audit = await prisma.auditLog.findFirst({
      where: { action: 'milestone.approved', targetId: milestone.id },
    });
    assert.ok(audit);
    assert.equal(audit.actorId, fixture.homeowner.user.id);
  });
});

describe('Phase 5 milestone start ordering', () => {
  test('a later milestone cannot start until earlier milestones are approved or paid', async () => {
    const fixture = await projectFixture({
      milestoneStatuses: ['pending', 'pending'],
      projectStatus: 'active',
    });
    const later = fixture.milestones[1];

    const blocked = expect(
      await request(app)
        .post(`/api/contractor/milestones/${later.id}/start`)
        .set('Cookie', fixture.contractor.cookies)
        .send({ reason: 'Starting out of order' }),
      409
    );
    assert.match(blocked.error, /earlier milestones/i);

    const milestones = await prisma.milestone.findMany({
      where: { projectId: fixture.project.id },
      orderBy: { sequence: 'asc' },
    });
    assert.deepEqual(milestones.map((item) => item.status), ['pending', 'pending']);
  });

  test('the next milestone can start once earlier milestones are approved or paid', async () => {
    const fixture = await projectFixture({
      milestoneStatuses: ['paid', 'pending'],
      projectStatus: 'active',
    });
    const later = fixture.milestones[1];

    const started = expect(
      await request(app)
        .post(`/api/contractor/milestones/${later.id}/start`)
        .set('Cookie', fixture.contractor.cookies)
        .send({ reason: 'Earlier stage settled' }),
      200
    ).milestone;
    assert.equal(started.status, 'in_progress');
  });

  test('work cannot start while the project is not active', async () => {
    const fixture = await projectFixture({ projectStatus: 'planning' });
    const first = fixture.milestones[0];

    const blocked = expect(
      await request(app)
        .post(`/api/contractor/milestones/${first.id}/start`)
        .set('Cookie', fixture.contractor.cookies)
        .send({ reason: 'Trying before activation' }),
      409
    );
    assert.match(blocked.error, /project.*active/i);

    await prisma.project.update({
      where: { id: fixture.project.id },
      data: { status: 'active' },
    });
    const started = expect(
      await request(app)
        .post(`/api/contractor/milestones/${first.id}/start`)
        .set('Cookie', fixture.contractor.cookies)
        .send({ reason: 'Project activated' }),
      200
    ).milestone;
    assert.equal(started.status, 'in_progress');
  });
});

describe('Phase 5 milestone proof privacy', () => {
  test('proof is private and download requires project-party authorization', async () => {
    const fixture = await projectFixture({ projectStatus: 'active' });
    const [milestone] = fixture.milestones;
    await request(app)
      .post(`/api/contractor/milestones/${milestone.id}/start`)
      .set('Cookie', fixture.contractor.cookies)
      .send({});
    const uploaded = expect(await uploadProof(fixture, milestone.id, fixture.contractor.cookies), 201);
    const proofId = uploaded.proof.id;
    const stored = await prisma.milestoneProof.findUnique({ where: { id: proofId } });
    assert.ok(stored.storagePath.startsWith(config.privateUploadDir));

    const download = await request(app)
      .get(`/api/homeowner/milestones/${milestone.id}/proof/${proofId}`)
      .set('Cookie', fixture.homeowner.cookies);
    expect(download, 200);
    assert.match(download.headers['content-type'], /image\/webp/);

    const contractorDownload = await request(app)
      .get(`/api/contractor/milestones/${milestone.id}/proof/${proofId}`)
      .set('Cookie', fixture.contractor.cookies);
    expect(contractorDownload, 200);

    const otherContractor = await createContractorActor('proof-other@test.local', 'Other Proof Interiors');
    expect(
      await request(app)
        .get(`/api/contractor/milestones/${milestone.id}/proof/${proofId}`)
        .set('Cookie', otherContractor.cookies),
      404
    );

    const filename = path.basename(stored.storagePath);
    expect(await request(app).get(`/uploads/${filename}`), 404);
  });

  test('proof download refuses a path traversal outside the private upload root', async () => {
    const fixture = await projectFixture({ projectStatus: 'active' });
    const [milestone] = fixture.milestones;
    await request(app)
      .post(`/api/contractor/milestones/${milestone.id}/start`)
      .set('Cookie', fixture.contractor.cookies)
      .send({});
    const uploaded = expect(await uploadProof(fixture, milestone.id, fixture.contractor.cookies), 201);
    const proofId = uploaded.proof.id;

    const outside = path.join(os.tmpdir(), `cc-outside-proof-${process.pid}.png`);
    await fs.writeFile(outside, tinyPng);
    try {
      const traversal = `${config.privateUploadDir}${path.sep}..${path.sep}${path.basename(outside)}`;
      await prisma.milestoneProof.update({
        where: { id: proofId },
        data: { storagePath: traversal },
      });

      const response = await request(app)
        .get(`/api/homeowner/milestones/${milestone.id}/proof/${proofId}`)
        .set('Cookie', fixture.homeowner.cookies);
      assert.equal(response.status, 404);
      assert.equal(response.body.error, 'Proof not found');
    } finally {
      await fs.rm(outside, { force: true });
    }
  });

  test('proof download rejects a proof owned by another project', async () => {
    const fixture = await projectFixture({ projectStatus: 'active' });
    const [milestone] = fixture.milestones;
    await request(app)
      .post(`/api/contractor/milestones/${milestone.id}/start`)
      .set('Cookie', fixture.contractor.cookies)
      .send({});
    const uploaded = expect(await uploadProof(fixture, milestone.id, fixture.contractor.cookies), 201);

    const otherOwner = await createHomeowner({ email: 'proof-other-owner@test.local' });
    const otherBrief = await prisma.brief.create({
      data: {
        homeownerId: otherOwner.user.id,
        title: 'Another project',
        status: 'closed',
        submittedAt: now(),
        closedAt: now(),
      },
    });
    const otherQuote = await prisma.quote.create({
      data: {
        briefId: otherBrief.id,
        contractorId: fixture.contractor.profile.id,
        amount: 100000,
        labourCost: 40000,
        materialCost: 60000,
        scope: 'Another scope',
        approvalStatus: 'approved',
        submittedAt: now(),
        reviewedAt: now(),
        approvedSnapshot: { amount: 100000 },
      },
    });
    const otherProject = await prisma.project.create({
      data: {
        briefId: otherBrief.id,
        quoteId: otherQuote.id,
        contractorId: fixture.contractor.profile.id,
        homeownerId: otherOwner.user.id,
        status: 'active',
      },
    });
    const otherMilestone = await prisma.milestone.create({
      data: {
        projectId: otherProject.id,
        title: 'Another stage',
        sequence: 1,
        amount: 100000,
        status: 'in_progress',
      },
    });

    const response = await request(app)
      .get(`/api/homeowner/milestones/${otherMilestone.id}/proof/${uploaded.proof.id}`)
      .set('Cookie', otherOwner.cookies);
    assert.equal(response.status, 404);
    assert.equal(response.body.error, 'Proof not found');
  });
});

describe('Phase 5 issues', () => {
  test('project parties can raise issues and admin resolution is audited', async () => {
    const fixture = await projectFixture();
    const [milestone] = fixture.milestones;
    const otherHomeowner = await createHomeowner({ email: 'issue-other@test.local' });

    const created = expect(
      await request(app)
        .post(`/api/homeowner/projects/${fixture.project.id}/issues`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ title: 'Material mismatch', description: 'Delivered material differs from the agreed scope', milestoneId: milestone.id }),
      201
    );
    assert.equal(created.issue.status, 'open');

    const contractorIssues = expect(
      await request(app).get('/api/contractor/issues').set('Cookie', fixture.contractor.cookies),
      200
    );
    assert.equal(contractorIssues.issues.length, 1);

    const otherIssues = expect(
      await request(app).get('/api/homeowner/issues').set('Cookie', otherHomeowner.cookies),
      200
    );
    assert.equal(otherIssues.issues.length, 0);

    expect(
      await request(app)
        .post(`/api/admin/issues/${created.issue.id}/resolve`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ status: 'resolved', resolution: 'Agreed replacement' }),
      403
    );

    const resolved = expect(
      await request(app)
        .post(`/api/admin/issues/${created.issue.id}/resolve`)
        .set('Cookie', fixture.admin.cookies)
        .send({ status: 'resolved', resolution: 'Agreed replacement' }),
      200
    );
    assert.equal(resolved.issue.status, 'resolved');
    assert.equal(resolved.issue.resolution, 'Agreed replacement');

    const audit = await prisma.auditLog.findFirst({
      where: { action: 'issue.resolved', targetId: created.issue.id },
    });
    assert.ok(audit);
    assert.equal(audit.actorId, fixture.admin.user.id);
  });
});

describe('Phase 5 direct UPI recording', () => {
  test('payment uses agreement fee snapshots and freezes the milestone', async () => {
    const fixture = await projectFixture({
      homeownerFeeRate: 0.05,
      contractorFeeRate: 0.10,
    });
    const paidMilestone = fixture.milestones[1];

    expect(
      await request(app)
        .post(`/api/contractor/milestones/${paidMilestone.id}/payment`)
        .set('Cookie', fixture.contractor.cookies)
        .send({ amount: 150000, upiRef: 'UPI-WRONG-ROLE', feeAcknowledged: true }),
      404
    );

    const recorded = expect(
      await request(app)
        .post(`/api/homeowner/milestones/${paidMilestone.id}/payment`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ amount: 150000, upiRef: 'UPI-PHASE5-001', feeAcknowledged: true }),
      201
    );
    assert.equal(recorded.payment.status, 'received');
    assert.equal(recorded.milestone.status, 'paid');
    assert.equal(recorded.fees.length, 2);
    assert.equal(money(recorded.fees[0].rate), 0.05);
    assert.equal(money(recorded.fees[1].rate), 0.1);

    const payment = await prisma.payment.findUnique({ where: { id: recorded.payment.id }, include: { fees: true } });
    assert.equal(money(payment.amount), 150000);
    assert.deepEqual(
      payment.fees.map((fee) => money(fee.amount)),
      [7500, 15000]
    );

    const audit = await prisma.auditLog.findFirst({
      where: { action: 'payment.recorded', targetId: payment.id },
    });
    assert.ok(audit);
    assert.equal(audit.actorId, fixture.homeowner.user.id);
  });

  test('duplicate UPI references and non-approved milestones are rejected', async () => {
    const fixture = await projectFixture({ milestoneStatuses: ['pending', 'approved', 'approved'] });
    const [draftMilestone, approvedMilestone, secondApproved] = fixture.milestones;

    expect(
      await request(app)
        .post(`/api/homeowner/milestones/${draftMilestone.id}/payment`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ amount: 150000, upiRef: 'UPI-NOT-APPROVED', feeAcknowledged: true }),
      409
    );

    expect(
      await request(app)
        .post(`/api/homeowner/milestones/${approvedMilestone.id}/payment`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ amount: 150000, upiRef: 'UPI-NO-ACK' }),
      400
    );

    expect(
      await request(app)
        .post(`/api/homeowner/milestones/${approvedMilestone.id}/payment`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ amount: 100, upiRef: 'UPI-WRONG-AMOUNT', feeAcknowledged: true }),
      400
    );

    expect(
      await request(app)
        .post(`/api/homeowner/milestones/${approvedMilestone.id}/payment`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ amount: 150000, upiRef: 'UPI-FIRST', feeAcknowledged: true }),
      201
    );

    const duplicate = expect(
      await request(app)
        .post(`/api/homeowner/milestones/${secondApproved.id}/payment`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ amount: 150000, upiRef: 'UPI-FIRST', feeAcknowledged: true }),
      409
    );
    assert.match(duplicate.error, /UPI reference/i);

    const payments = await prisma.payment.findMany({
      where: { milestoneId: approvedMilestone.id },
    });
    assert.equal(payments.length, 1);
    const rolledBack = await prisma.payment.findMany({
      where: { milestoneId: secondApproved.id },
    });
    assert.equal(rolledBack.length, 0);
    const after = await prisma.milestone.findUnique({ where: { id: approvedMilestone.id } });
    assert.equal(after.status, 'paid');
    const stillApproved = await prisma.milestone.findUnique({ where: { id: secondApproved.id } });
    assert.equal(stillApproved.status, 'approved');
  });

  test('concurrent recordings for one milestone create exactly one payment', async () => {
    const fixture = await projectFixture({ milestoneStatuses: ['approved'] });
    const milestone = fixture.milestones[0];
    const record = (upiRef) =>
      request(app)
        .post(`/api/homeowner/milestones/${milestone.id}/payment`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ amount: 150000, upiRef, feeAcknowledged: true });

    const responses = await Promise.all([record('UPI-RACE-A'), record('UPI-RACE-B')]);
    assert.deepEqual(
      responses.map((response) => response.status).sort((left, right) => left - right),
      [201, 409]
    );

    const payments = await prisma.payment.findMany({ where: { milestoneId: milestone.id } });
    assert.equal(payments.length, 1);
    const updated = await prisma.milestone.findUnique({ where: { id: milestone.id } });
    assert.equal(updated.status, 'paid');
  });
});

describe('Phase 5 fee tracking and project management', () => {
  test('admin records append-only fee corrections and manages project status', async () => {
    const fixture = await projectFixture();
    const approvedMilestone = fixture.milestones[1];
    const recorded = expect(
      await request(app)
        .post(`/api/homeowner/milestones/${approvedMilestone.id}/payment`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ amount: 150000, upiRef: 'UPI-FEE-CORRECTION', feeAcknowledged: true }),
      201
    );
    const original = recorded.fees[0];

    const feeList = expect(
      await request(app).get('/api/admin/fees').set('Cookie', fixture.admin.cookies),
      200
    );
    assert.equal(feeList.fees.length, 2);
    expect(await request(app).get('/api/admin/fees').set('Cookie', fixture.homeowner.cookies), 403);

    expect(
      await request(app)
        .post(`/api/admin/fees/${original.id}/correct`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ amount: 8000, reason: 'Rounding correction' }),
      403
    );

    const corrected = expect(
      await request(app)
        .post(`/api/admin/fees/${original.id}/correct`)
        .set('Cookie', fixture.admin.cookies)
        .send({ amount: 8000, reason: 'Rounding correction' }),
      201
    );
    assert.equal(corrected.fee.status, 'corrected');
    assert.equal(corrected.fee.correctsId, original.id);
    const unchanged = await prisma.fee.findUnique({ where: { id: original.id } });
    assert.equal(money(unchanged.amount), money(original.amount));

    expect(
      await request(app)
        .post(`/api/admin/projects/${fixture.project.id}/status`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ status: 'active' }),
      403
    );

    const activated = expect(
      await request(app)
        .post(`/api/admin/projects/${fixture.project.id}/status`)
        .set('Cookie', fixture.admin.cookies)
        .send({ status: 'active', reason: 'Work authorised' }),
      200
    );
    assert.equal(activated.project.status, 'active');
    assert.ok(activated.project.startedAt);

    const history = await prisma.statusHistory.findFirst({
      where: { entityType: 'project', entityId: fixture.project.id, toStatus: 'active' },
    });
    assert.ok(history);
  });
});
