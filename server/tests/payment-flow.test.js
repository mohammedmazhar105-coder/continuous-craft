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

  test('cancellation must include every funded milestone and closes open issues', async () => {
    const fixture = await paymentFixture();
    const [first, second] = fixture.milestones;
    await fundFirst(fixture, 150000);
    expect(
      await adminPost(fixture, `/milestones/${second.id}/fund`, {
        amount: 100000,
        reference: 'BANK-002',
      }),
      201
    );

    const issue = expect(
      await homeownerPost(fixture, `/projects/${fixture.project.id}/issues`, {
        title: 'Finish mismatch',
        description: 'The finish does not match the written scope',
        milestoneId: first.id,
      }),
      201
    ).issue;

    const projectIssue = expect(
      await homeownerPost(fixture, `/projects/${fixture.project.id}/issues`, {
        title: 'Project-level concern',
        description: 'The schedule no longer works for the household',
      }),
      201
    ).issue;

    const missing = expect(
      await adminPost(fixture, `/projects/${fixture.project.id}/cancellation/settle`, {
        reason: 'Project cancelled',
        reference: 'SETTLE-MISSING',
        milestones: [{ milestoneId: first.id, completedWorkValue: 0 }],
      }),
      409
    );
    assert.match(missing.error, /All funded milestones/);

    expect(
      await adminPost(fixture, `/projects/${fixture.project.id}/cancellation/preview`, {
        milestones: [
          { milestoneId: first.id, completedWorkValue: 0 },
          { milestoneId: first.id, completedWorkValue: 0 },
        ],
      }),
      400
    );

    expect(
      await adminPost(fixture, `/projects/${fixture.project.id}/cancellation/settle`, {
        reason: 'Project cancelled by mutual agreement',
        reference: 'SETTLE-ALL',
        milestones: [
          { milestoneId: first.id, completedWorkValue: 0 },
          { milestoneId: second.id, completedWorkValue: 0 },
        ],
      }),
      201
    );

    const closed = await prisma.issue.findUnique({ where: { id: issue.id } });
    assert.equal(closed.status, 'closed');
    assert.equal(closed.decision, 'cancellation_settlement');
    assert.ok(closed.resolvedAt);
    const closedProjectIssue = await prisma.issue.findUnique({ where: { id: projectIssue.id } });
    assert.equal(closedProjectIssue.status, 'closed');
    assert.equal(closedProjectIssue.decision, 'cancellation_settlement');
    assert.ok(closedProjectIssue.resolvedAt);
  });

  test('issue decisions restore the milestone working state', async () => {
    const fixture = await paymentFixture();
    const milestone = fixture.milestones[0];
    await fundFirst(fixture, 150000);
    expect(
      await contractorPost(fixture, `/milestones/${milestone.id}/start`, { reason: 'Starting' }),
      200
    );

    const noProofIssue = expect(
      await homeownerPost(fixture, `/projects/${fixture.project.id}/issues`, {
        title: 'Start mismatch',
        description: 'The work started before the agreed plan was confirmed',
        milestoneId: milestone.id,
      }),
      201
    ).issue;
    let stored = await prisma.milestone.findUnique({ where: { id: milestone.id } });
    assert.equal(stored.status, 'disputed');
    assert.equal(stored.statusBeforeDispute, 'in_progress');

    // Admin approval follows the same proof rule as homeowner approval.
    expect(
      await adminPost(fixture, `/milestones/${milestone.id}/decision`, {
        decision: 'approve',
        reason: 'Trying to approve without proof',
      }),
      409
    );

    const recheck = expect(
      await adminPost(fixture, `/issues/${noProofIssue.id}/decision`, {
        decision: 'fix_recheck',
        reason: 'Please send new photos',
      }),
      200
    );
    assert.equal(recheck.issue.status, 'in_progress');
    assert.equal(recheck.issue.resolvedAt, null);
    stored = await prisma.milestone.findUnique({ where: { id: milestone.id } });
    assert.equal(stored.status, 'in_progress');
    assert.equal(stored.statusBeforeDispute, null);
    assert.equal(stored.completionSubmittedAt, null);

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

    const secondIssue = expect(
      await homeownerPost(fixture, `/projects/${fixture.project.id}/issues`, {
        title: 'Finish mismatch',
        description: 'The finish does not match the written scope',
        milestoneId: milestone.id,
      }),
      201
    ).issue;
    stored = await prisma.milestone.findUnique({ where: { id: milestone.id } });
    assert.equal(stored.status, 'disputed');
    assert.equal(stored.statusBeforeDispute, 'completed_pending_approval');

    const resolved = expect(
      await adminPost(fixture, `/issues/${secondIssue.id}/decision`, {
        decision: 'resolved',
        reason: 'Replacement accepted',
      }),
      200
    );
    assert.equal(resolved.issue.status, 'resolved');
    assert.ok(resolved.issue.resolvedAt);
    stored = await prisma.milestone.findUnique({ where: { id: milestone.id } });
    assert.equal(stored.status, 'completed_pending_approval');
    assert.ok(stored.completionSubmittedAt);
    assert.equal(stored.statusBeforeDispute, null);
  });

  test('approval deadline needs completionSubmittedAt and applies on project reads', async () => {
    const fixture = await paymentFixture();
    const milestone = fixture.milestones[0];
    await fundFirst(fixture, 150000);
    const fourDaysAgo = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000);

    await prisma.milestone.update({
      where: { id: milestone.id },
      data: {
        status: 'completed_pending_approval',
        completionSubmittedAt: null,
        updatedAt: fourDaysAgo,
      },
    });
    const withoutTimestamp = expect(
      await request(app)
        .get(`/api/homeowner/projects/${fixture.project.id}/detail`)
        .set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(
      withoutTimestamp.milestones.find((row) => row.id === milestone.id).status,
      'completed_pending_approval'
    );

    await prisma.milestone.update({
      where: { id: milestone.id },
      data: { completionSubmittedAt: fourDaysAgo, updatedAt: new Date() },
    });
    const withTimestamp = expect(
      await request(app)
        .get(`/api/homeowner/projects/${fixture.project.id}/detail`)
        .set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(
      withTimestamp.milestones.find((row) => row.id === milestone.id).status,
      'needs_staff_review'
    );
  });

  test('project cannot be cancelled directly while funded work is unsettled', async () => {
    const fixture = await paymentFixture();
    await fundFirst(fixture, 150000);

    const blocked = expect(
      await adminPost(fixture, `/projects/${fixture.project.id}/status`, { status: 'cancelled' }),
      409
    );
    assert.match(blocked.error, /cancellation settlement panel/i);
    assert.equal(
      (await prisma.project.findUnique({ where: { id: fixture.project.id } })).status,
      'active'
    );
  });

  test('project cannot be completed unless every milestone is finished', async () => {
    const fixture = await paymentFixture();
    // milestone 1 funded but not finished; milestone 2 not funded yet
    await fundFirst(fixture, 150000);

    const blockedFunded = expect(
      await adminPost(fixture, `/projects/${fixture.project.id}/status`, { status: 'completed' }),
      409
    );
    assert.match(blockedFunded.error, /every milestone|still/i);

    // Even without funding, an unfinished milestone blocks completion.
    const unfunded = await paymentFixture({ prefix: 'completion-unfunded' });
    const blockedUnfunded = expect(
      await adminPost(unfunded, `/projects/${unfunded.project.id}/status`, { status: 'completed' }),
      409
    );
    assert.match(blockedUnfunded.error, /every milestone|still/i);
  });

  test('refund closes an open issue on the same milestone', async () => {
    const fixture = await paymentFixture();
    const milestone = fixture.milestones[0];
    await fundFirst(fixture, 150000);
    const issue = expect(
      await homeownerPost(fixture, `/projects/${fixture.project.id}/issues`, {
        title: 'Cannot proceed',
        description: 'Work cannot continue on this stage',
        milestoneId: milestone.id,
      }),
      201
    ).issue;

    expect(
      await adminPost(fixture, `/milestones/${milestone.id}/refund`, {
        amount: 150000,
        reference: 'REFUND-ISSUE',
      }),
      201
    );

    const closed = await prisma.issue.findUnique({ where: { id: issue.id } });
    assert.equal(closed.status, 'closed');
    assert.equal(closed.decision, 'refund');
    assert.ok(closed.resolvedAt);
  });

  test('approved milestone with a legacy open issue is held from release', async () => {
    const fixture = await paymentFixture();
    const milestone = fixture.milestones[0];
    await advanceToApproved(fixture);

    // Model a legacy issue that did not freeze an already-approved milestone.
    await prisma.issue.create({
      data: {
        projectId: fixture.project.id,
        milestoneId: milestone.id,
        raisedById: fixture.homeowner.user.id,
        title: 'Legacy open issue',
        description: 'Recorded before approved milestones were frozen',
      },
    });

    const queues = expect(
      await request(app)
        .get('/api/admin/payments/queues')
        .set('Cookie', fixture.admin.cookies),
      200
    );
    const row = queues.releases.find((item) => item.milestoneId === milestone.id);
    assert.ok(row);
    assert.equal(row.releaseHold, true);

    expect(
      await adminPost(fixture, `/milestones/${milestone.id}/release`, {
        amount: 135000,
        reference: 'RELEASE-HELD',
      }),
      409
    );
  });

  test('ledger enforces one funding, release and refund event per milestone', async () => {
    const fixture = await paymentFixture();
    const milestone = fixture.milestones[0];

    // Funding: duplicate attempts (concurrent) fail cleanly with 409.
    const fundPayload = { amount: 150000, reference: 'BANK-001', note: 'Received in company account' };
    const [fundA, fundB] = await Promise.all([
      request(app).post(`/api/admin/milestones/${milestone.id}/fund`).set('Cookie', fixture.admin.cookies).send(fundPayload),
      request(app).post(`/api/admin/milestones/${milestone.id}/fund`).set('Cookie', fixture.admin.cookies).send({ ...fundPayload, reference: 'BANK-001B' }),
    ]);
    const fundStatuses = [fundA.status, fundB.status].sort();
    assert.deepEqual(fundStatuses, [201, 409], `fund statuses: ${JSON.stringify(fundStatuses)} ${fundA.body?.error || ''} ${fundB.body?.error || ''}`);
    const fundErr = [fundA, fundB].find((r) => r.status === 409);
    assert.equal(typeof fundErr.body.error, 'string');
    assert.ok(fundErr.body.error.length > 0);

    // Release: advance to approved, then duplicate release attempts fail cleanly.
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
      await contractorPost(fixture, `/milestones/${milestone.id}/submit`, { reason: 'Completed to scope' }),
      200
    );
    expect(
      await homeownerPost(fixture, `/milestones/${milestone.id}/approve`, { reason: 'Matches the agreed scope' }),
      200
    );
    const releasePayload = { amount: 135000, reference: 'BANK-REL-001', note: 'Released after approval' };
    const [relA, relB] = await Promise.all([
      request(app).post(`/api/admin/milestones/${milestone.id}/release`).set('Cookie', fixture.admin.cookies).send(releasePayload),
      request(app).post(`/api/admin/milestones/${milestone.id}/release`).set('Cookie', fixture.admin.cookies).send({ ...releasePayload, reference: 'BANK-REL-001B' }),
    ]);
    const relStatuses = [relA.status, relB.status].sort();
    assert.deepEqual(relStatuses, [201, 409], `release statuses: ${JSON.stringify(relStatuses)} ${relA.body?.error || ''} ${relB.body?.error || ''}`);
    const relErr = [relA, relB].find((r) => r.status === 409);
    assert.equal(typeof relErr.body.error, 'string');
    assert.ok(relErr.body.error.length > 0);

    // Refund: separate funded milestone, duplicate refund attempts fail cleanly.
    const refundMilestone = fixture.milestones[1];
    await adminPost(fixture, `/milestones/${refundMilestone.id}/fund`, {
      amount: 100000,
      reference: 'BANK-002',
      note: 'Received in company account',
    });
    const refundPayload = { amount: 100000, reference: 'BANK-REF-001', note: 'Refunded' };
    const [refA, refB] = await Promise.all([
      request(app).post(`/api/admin/milestones/${refundMilestone.id}/refund`).set('Cookie', fixture.admin.cookies).send(refundPayload),
      request(app).post(`/api/admin/milestones/${refundMilestone.id}/refund`).set('Cookie', fixture.admin.cookies).send({ ...refundPayload, reference: 'BANK-REF-001B' }),
    ]);
    const refStatuses = [refA.status, refB.status].sort();
    assert.deepEqual(refStatuses, [201, 409], `refund statuses: ${JSON.stringify(refStatuses)} ${refA.body?.error || ''} ${refB.body?.error || ''}`);
    const refErr = [refA, refB].find((r) => r.status === 409);
    assert.equal(typeof refErr.body.error, 'string');
    assert.ok(refErr.body.error.length > 0);
  });

  test('admin can view money timeline and export CSV safely (admins only)', async () => {
    const fixture = await paymentFixture();
    const milestone = fixture.milestones[0];
    await advanceToApproved(fixture);
    expect(
      await adminPost(fixture, `/milestones/${milestone.id}/release`, {
        amount: 135000,
        reference: '=BANK-REL-001',
        note: '+released by admin',
      }),
      201
    );

    const timeline = expect(
      await request(app).get(`/api/admin/ledger?projectId=${fixture.project.id}`).set('Cookie', fixture.admin.cookies),
      200
    );
    assert.ok(Array.isArray(timeline.entries));
    assert.ok(timeline.entries.length >= 3);
    assert.deepEqual(
      timeline.entries.map((entry) => entry.type),
      ['homeowner_funding', 'contractor_release', 'contractor_fee']
    );
    assert.deepEqual(
      timeline.entries.map((entry) => entry.statusAfter),
      ['funded', 'released', 'released']
    );
    assert.equal(timeline.entries[0].recordedBy.email, fixture.admin.user.email);
    assert.equal(timeline.entries[0].projectId, fixture.project.id);
    assert.equal(timeline.entries[0].milestoneId, milestone.id);

    const byMilestone = expect(
      await request(app).get(`/api/admin/ledger?milestoneId=${milestone.id}`).set('Cookie', fixture.admin.cookies),
      200
    );
    assert.equal(byMilestone.entries.length, 3);

    const csvRes = await request(app)
      .get(`/api/admin/ledger/export?projectId=${fixture.project.id}`)
      .set('Cookie', fixture.admin.cookies);
    assert.equal(csvRes.status, 200);
    assert.match(String(csvRes.headers['content-type']), /text\/csv/);
    const csv = csvRes.text;
    assert.match(csv.split('\n')[0], /projectId.*milestoneId.*eventType.*amount.*fee.*reference.*recordedBy.*time/);
    assert.ok(csv.includes("'=BANK-REL-001"));
    assert.ok(!csv.includes('"=BANK-REL-001"'));
    assert.ok(csv.includes(`"${fixture.project.id}"`));
    assert.ok(csv.includes('"contractor_fee"'));

    const homeowner = await request(app).get(`/api/admin/ledger?projectId=${fixture.project.id}`).set('Cookie', fixture.homeowner.cookies);
    assert.equal(homeowner.status, 403);
    const contractor = await request(app).get(`/api/admin/ledger/export?projectId=${fixture.project.id}`).set('Cookie', fixture.contractor.cookies);
    assert.equal(contractor.status, 403);
  });
});
