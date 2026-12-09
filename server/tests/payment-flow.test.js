import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { resetDb, tinyPng } from './helpers.js';
import { paymentFixture } from './paymentFixtures.js';

beforeEach(async () => {
  await resetDb();
});

function expect(response, status) {
  assert.equal(response.status, status, `${response.body?.error || ''} ${response.text || ''}`);
  return response.body;
}

const adminPost = (fixture, path, body) =>
  request(app).post(`/api/admin${path}`).set('Cookie', fixture.admin.cookies).send(body);

const contractorPost = (fixture, path, body) =>
  request(app).post(`/api/contractor${path}`).set('Cookie', fixture.contractor.cookies).send(body);

const homeownerPost = (fixture, path, body) =>
  request(app).post(`/api/homeowner${path}`).set('Cookie', fixture.homeowner.cookies).send(body);

async function fundFirst(fixture, amount = 150000) {
  return expect(
    await adminPost(fixture, `/milestones/${fixture.milestones[0].id}/fund`, {
      amount,
      reference: 'BANK-001',
      note: 'Received in company account',
    }),
    201
  );
}

async function advanceToApproved(fixture) {
  const milestone = fixture.milestones[0];
  await fundFirst(fixture, 150000);
  expect(
    await contractorPost(fixture, `/milestones/${milestone.id}/start`, { reason: 'Starting' }),
    200
  );
  expect(
    await request(app)
      .post(`/api/contractor/milestones/${milestone.id}/proof`)
      .set('Cookie', fixture.contractor.cookies)
      .field('caption', 'Completed stage')
      .attach('photo', tinyPng, { filename: 'stage.png', contentType: 'image/png' }),
    201
  );
  expect(
    await contractorPost(fixture, `/milestones/${milestone.id}/submit`, {
      reason: 'Completed to scope',
    }),
    200
  );
  expect(
    await homeownerPost(fixture, `/milestones/${milestone.id}/approve`, {
      reason: 'Matches the agreed scope',
    }),
    200
  );
}

describe('company-collected milestone flow', () => {
  test('contractor cannot start work before the milestone is funded', async () => {
    const fixture = await paymentFixture();
    const milestone = fixture.milestones[0];

    const blocked = expect(
      await contractorPost(fixture, `/milestones/${milestone.id}/start`, { reason: 'Early start' }),
      409
    );
    assert.match(blocked.error, /funded/i);
    assert.equal(
      (await prisma.milestone.findUnique({ where: { id: milestone.id } })).status,
      'awaiting_payment'
    );

    await fundFirst(fixture, 150000);
    const started = expect(
      await contractorPost(fixture, `/milestones/${milestone.id}/start`, { reason: 'Now funded' }),
      200
    );
    assert.equal(started.milestone.status, 'in_progress');
  });

  test('funding must be exact, in order and only once', async () => {
    const fixture = await paymentFixture();
    const [first, second] = fixture.milestones;

    expect(
      await adminPost(fixture, `/milestones/${first.id}/fund`, {
        amount: 149999,
        reference: 'BANK-WRONG',
      }),
      400
    );
    const outOfOrder = expect(
      await adminPost(fixture, `/milestones/${second.id}/fund`, {
        amount: 100000,
        reference: 'BANK-SECOND',
      }),
      409
    );
    assert.match(outOfOrder.error, /in order/i);

    const funded = await fundFirst(fixture, 150000);
    assert.equal(funded.milestone.status, 'funded');
    assert.ok(funded.milestone.fundedAt);
    assert.equal(funded.ledgerEntry.type, 'homeowner_funding');
    assert.equal(funded.ledgerEntry.amount, 150000);

    const project = await prisma.project.findUnique({ where: { id: fixture.project.id } });
    assert.equal(project.status, 'active');

    const duplicate = expect(
      await adminPost(fixture, `/milestones/${first.id}/fund`, {
        amount: 150000,
        reference: 'BANK-DUPLICATE',
      }),
      409
    );
    assert.match(duplicate.error, /already been funded/i);
    assert.equal(
      await prisma.paymentLedgerEntry.count({
        where: { milestoneId: first.id, type: 'homeowner_funding' },
      }),
      1
    );
  });

  test('three-day approval window moves the milestone to staff review and never auto-approves', async () => {
    const fixture = await paymentFixture();
    const milestone = fixture.milestones[0];
    await fundFirst(fixture, 150000);
    expect(
      await contractorPost(fixture, `/milestones/${milestone.id}/start`, { reason: 'Starting' }),
      200
    );
    await request(app)
      .post(`/api/contractor/milestones/${milestone.id}/proof`)
      .set('Cookie', fixture.contractor.cookies)
      .field('caption', 'Completed stage')
      .attach('photo', tinyPng, { filename: 'stage.png', contentType: 'image/png' });
    const submitted = expect(
      await contractorPost(fixture, `/milestones/${milestone.id}/submit`, {
        reason: 'Completed to scope',
      }),
      200
    );
    assert.equal(submitted.milestone.status, 'completed_pending_approval');
    assert.ok(submitted.milestone.completionSubmittedAt);

    const fourDaysAgo = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000);
    await prisma.milestone.update({
      where: { id: milestone.id },
      data: { completionSubmittedAt: fourDaysAgo, updatedAt: fourDaysAgo },
    });

    const detail = expect(
      await request(app)
        .get(`/api/homeowner/projects/${fixture.project.id}/detail`)
        .set('Cookie', fixture.homeowner.cookies),
      200
    );
    const read = detail.milestones.find((row) => row.id === milestone.id);
    assert.equal(read.status, 'needs_staff_review');
    assert.notEqual(read.status, 'approved');

    const queues = expect(
      await request(app)
        .get('/api/admin/payments/queues')
        .set('Cookie', fixture.admin.cookies),
      200
    );
    assert.ok(queues.needsStaffReview.some((row) => row.milestoneId === milestone.id));
    assert.ok(!queues.releases.some((row) => row.milestoneId === milestone.id));

    const history = await prisma.statusHistory.findFirst({
      where: {
        entityId: milestone.id,
        fromStatus: 'completed_pending_approval',
        toStatus: 'needs_staff_review',
      },
    });
    assert.ok(history);
  });

  test('raising an issue freezes the milestone and blocks approval', async () => {
    const fixture = await paymentFixture();
    const milestone = fixture.milestones[0];
    await fundFirst(fixture, 150000);
    expect(
      await contractorPost(fixture, `/milestones/${milestone.id}/start`, { reason: 'Starting' }),
      200
    );
    await request(app)
      .post(`/api/contractor/milestones/${milestone.id}/proof`)
      .set('Cookie', fixture.contractor.cookies)
      .field('caption', 'Completed stage')
      .attach('photo', tinyPng, { filename: 'stage.png', contentType: 'image/png' });
    expect(
      await contractorPost(fixture, `/milestones/${milestone.id}/submit`, {
        reason: 'Completed to scope',
      }),
      200
    );

    expect(
      await homeownerPost(fixture, `/projects/${fixture.project.id}/issues`, {
        title: 'Finish mismatch',
        description: 'The finish does not match the written scope',
        milestoneId: milestone.id,
      }),
      201
    );
    const frozen = await prisma.milestone.findUnique({ where: { id: milestone.id } });
    assert.equal(frozen.status, 'disputed');

    expect(
      await homeownerPost(fixture, `/milestones/${milestone.id}/approve`, {
        reason: 'Attempting approval while disputed',
      }),
      409
    );

    const decided = expect(
      await adminPost(fixture, `/milestones/${milestone.id}/decision`, {
        decision: 'approve',
        reason: 'Measured against the written scope and reference photos',
      }),
      200
    );
    assert.equal(decided.milestone.status, 'approved');
    const issue = await prisma.issue.findFirst({ where: { milestoneId: milestone.id } });
    assert.equal(issue.status, 'resolved');
    assert.equal(issue.decision, 'approve');
    assert.ok(issue.resolvedAt);
    assert.equal(issue.resolvedById, fixture.admin.user.id);
  });

  test('release pays the snapshotted contractor fee and cannot be recorded twice', async () => {
    const fixture = await paymentFixture();
    const milestone = fixture.milestones[0];
    await advanceToApproved(fixture);

    expect(
      await adminPost(fixture, `/milestones/${milestone.id}/release`, {
        amount: 150000,
        reference: 'RELEASE-FULL',
      }),
      400
    );

    const released = expect(
      await adminPost(fixture, `/milestones/${milestone.id}/release`, {
        amount: 135000,
        reference: 'RELEASE-001',
        note: 'Net after 10% contractor fee',
      }),
      201
    );
    assert.equal(released.milestone.status, 'released');
    assert.ok(released.milestone.releasedAt);
    assert.deepEqual(
      released.ledgerEntries.map((entry) => [entry.type, entry.amount]),
      [
        ['contractor_release', 135000],
        ['contractor_fee', 15000],
      ]
    );
    const funding = await prisma.paymentLedgerEntry.findFirst({
      where: { milestoneId: milestone.id, type: 'homeowner_funding' },
    });
    assert.equal(Number(funding.amount), 150000);

    expect(
      await adminPost(fixture, `/milestones/${milestone.id}/release`, {
        amount: 135000,
        reference: 'RELEASE-002',
      }),
      409
    );
  });

  test('cancellation shows the split before saving and records it once', async () => {
    const fixture = await paymentFixture();
    const milestone = fixture.milestones[0];
    await fundFirst(fixture, 150000);

    const preview = expect(
      await adminPost(fixture, `/projects/${fixture.project.id}/cancellation/preview`, {
        milestones: [{ milestoneId: milestone.id, completedWorkValue: 60000 }],
      }),
      200
    );
    assert.equal(preview.rows[0].funded, 150000);
    assert.equal(preview.rows[0].completed, 60000);
    assert.equal(preview.rows[0].fee, 6000);
    assert.equal(preview.rows[0].contractorPayout, 54000);
    assert.equal(preview.rows[0].homeownerRefund, 90000);
    assert.equal(preview.rows[0].status, 'partially_settled');
    assert.equal(preview.totals.homeownerRefund, 90000);
    assert.equal(preview.totals.contractorPayout, 54000);

    const settled = expect(
      await adminPost(fixture, `/projects/${fixture.project.id}/cancellation/settle`, {
        reason: 'Project cancelled by mutual agreement',
        reference: 'SETTLE-001',
        milestones: [{ milestoneId: milestone.id, completedWorkValue: 60000 }],
      }),
      201
    );
    assert.deepEqual(
      settled.ledgerEntries.map((entry) => [entry.type, entry.amount]),
      [
        ['contractor_release', 54000],
        ['contractor_fee', 6000],
        ['homeowner_refund', 90000],
      ]
    );
    const read = await prisma.milestone.findUnique({ where: { id: milestone.id } });
    assert.equal(read.status, 'partially_settled');
    assert.ok(read.settledAt);
    assert.equal(
      (await prisma.project.findUnique({ where: { id: fixture.project.id } })).status,
      'cancelled'
    );

    expect(
      await adminPost(fixture, `/projects/${fixture.project.id}/cancellation/settle`, {
        reason: 'Second attempt',
        reference: 'SETTLE-002',
        milestones: [{ milestoneId: milestone.id, completedWorkValue: 60000 }],
      }),
      409
    );
  });

  test('full refund returns the funded amount and blocks a second refund', async () => {
    const fixture = await paymentFixture();
    const milestone = fixture.milestones[0];
    await fundFirst(fixture, 150000);

    const refunded = expect(
      await adminPost(fixture, `/milestones/${milestone.id}/refund`, {
        amount: 150000,
        reference: 'REFUND-001',
      }),
      201
    );
    assert.equal(refunded.milestone.status, 'refunded');
    assert.equal(refunded.ledgerEntry.type, 'homeowner_refund');

    expect(
      await adminPost(fixture, `/milestones/${milestone.id}/refund`, {
        amount: 150000,
        reference: 'REFUND-002',
      }),
      409
    );
  });

  test('only admins record money events or read the queues', async () => {
    const fixture = await paymentFixture();
    const milestone = fixture.milestones[0];

    expect(
      await request(app)
        .post(`/api/admin/milestones/${milestone.id}/fund`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ amount: 150000, reference: 'HOMEOWNER' }),
      403
    );
    expect(
      await request(app)
        .post(`/api/admin/milestones/${milestone.id}/fund`)
        .set('Cookie', fixture.contractor.cookies)
        .send({ amount: 150000, reference: 'CONTRACTOR' }),
      403
    );
    expect(
      await request(app)
        .post(`/api/admin/milestones/${milestone.id}/release`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ amount: 135000, reference: 'HOMEOWNER' }),
      403
    );
    expect(
      await request(app)
        .get('/api/admin/payments/queues')
        .set('Cookie', fixture.contractor.cookies),
      403
    );
    expect(
      await request(app)
        .get(`/api/admin/projects/${fixture.project.id}/ledger`)
        .set('Cookie', fixture.homeowner.cookies),
      403
    );

    await fundFirst(fixture, 150000);
    const ownLedger = expect(
      await request(app)
        .get(`/api/homeowner/projects/${fixture.project.id}/ledger`)
        .set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(ownLedger.entries[0].type, 'homeowner_funding');
    expect(
      await request(app)
        .get(`/api/contractor/projects/${fixture.project.id}/ledger`)
        .set('Cookie', fixture.contractor.cookies),
      200
    );
  });
});
