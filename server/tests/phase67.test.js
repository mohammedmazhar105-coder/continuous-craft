import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { CONTRACTOR_PRIVATE_FIELDS } from '../src/constants.js';
import { createAdmin, createHomeowner, resetDb } from './helpers.js';

beforeEach(async () => {
  await resetDb();
});

const password = 'TestPassword123!';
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
      status: 'active',
      approvalStatus: 'approved',
      verificationLevel: 1,
      phone: '9000000000',
      upiId: 'contractor@upi',
      udyamNumber: 'UDYAM-TEST',
      idProofUrl: 'private/id-proof.png',
      references: ['Reference A'],
      adminNotes: 'Internal note',
      approvedSnapshot: {
        businessName,
        areasServed: ['Test Area'],
        specialities: ['Modular kitchens'],
        yearsWorking: 4,
        teamSize: 6,
      },
      ...overrides,
    },
  });
  return { user, profile, cookies: await login(email) };
}

async function projectFixture({
  prefix = 'p67',
  projectStatus = 'planning',
  milestoneStatuses = ['pending', 'approved'],
  homeownerFeeRate = 0.05,
  contractorFeeRate = 0.1,
} = {}) {
  const admin = await createAdmin({ email: `${prefix}-admin@test.local` });
  const homeowner = await createHomeowner({
    email: `${prefix}-homeowner@test.local`,
    name: `${prefix} Homeowner`,
  });
  const contractor = await createContractorActor(
    `${prefix}-contractor@test.local`,
    `${prefix} Interiors`
  );
  const stamp = new Date();

  const brief = await prisma.brief.create({
    data: {
      homeownerId: homeowner.user.id,
      title: `${prefix} project`,
      status: 'closed',
      submittedAt: stamp,
      closedAt: stamp,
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
      submittedAt: stamp,
      reviewedAt: stamp,
      approvedSnapshot: {
        amount: 300000,
        proposedStages: [
          { name: 'Stage one', sequence: 1, amount: 150000 },
          { name: 'Stage two', sequence: 2, amount: 150000 },
        ],
      },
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
      acceptedAt: stamp,
      homeownerAcceptedAt: stamp,
      contractorAcceptedAt: stamp,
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

async function addProof(milestoneId, uploadedById) {
  return prisma.milestoneProof.create({
    data: {
      milestoneId,
      uploadedById,
      storagePath: 'private-uploads/test-proof.png',
      mimeType: 'image/png',
      size: 10,
      caption: 'Stage proof metadata',
    },
  });
}

async function recordPayment(fixture, milestoneIndex = 1, upiRef = 'UPI-P67-DEFAULT') {
  return expect(
    await request(app)
      .post(`/api/homeowner/milestones/${fixture.milestones[milestoneIndex].id}/payment`)
      .set('Cookie', fixture.homeowner.cookies)
      .send({ amount: 150000, upiRef, feeAcknowledged: true }),
    201
  );
}

describe('Phase 6/7 authentication and role guards', () => {
  test('suspended identities are rejected and role boundaries remain server-side', async () => {
    const admin = await createAdmin({ email: 'p67-auth-admin@test.local' });
    const homeowner = await createHomeowner({ email: 'p67-auth-homeowner@test.local' });
    const contractor = await createContractorActor('p67-auth-contractor@test.local', 'Auth Interiors');

    expect(await request(app).get('/api/homeowner/dashboard').set('Cookie', homeowner.cookies), 200);

    const suspended = expect(
      await request(app)
        .post(`/api/admin/users/${homeowner.user.id}/status`)
        .set('Cookie', admin.cookies)
        .send({ status: 'suspended', reason: 'Account review required' }),
      200
    );
    assert.equal(suspended.user.status, 'suspended');
    expect(await request(app).get('/api/homeowner/dashboard').set('Cookie', homeowner.cookies), 403);
    expect(
      await request(app).get('/api/homeowner/dashboard').set('Cookie', ['cc_token=not-a-token']),
      401
    );

    expect(await request(app).get('/api/homeowner/dashboard').set('Cookie', contractor.cookies), 403);
    expect(await request(app).get('/api/admin/dashboard').set('Cookie', contractor.cookies), 403);
    expect(await request(app).get('/api/admin/dashboard'), 401);
  });
});

describe('Phase 6 homeowner dashboards and financial visibility', () => {
  test('dashboard and project detail are derived from the owner project and accepted snapshot', async () => {
    const fixture = await projectFixture({ prefix: 'dash' });
    const other = await createHomeowner({ email: 'dash-other@test.local' });

    const dashboard = expect(
      await request(app).get('/api/homeowner/dashboard').set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(dashboard.account.id, fixture.homeowner.user.id);
    assert.equal(dashboard.activeProjects.count, 1);
    assert.equal(dashboard.activeProjects.items[0].id, fixture.project.id);
    assert.equal(dashboard.awaitingAction.count, 0);
    assert.equal(dashboard.quotesAwaitingDecision.count, 1);
    assert.equal(dashboard.quotesAwaitingDecision.items[0].id, fixture.quote.id);
    assert.ok(Array.isArray(dashboard.recentActivity));
    assert.equal(dashboard.unreadNotifications, 0);
    assert.match(dashboard.support.note, /in-app messages/i);
    // A-11: activity must never expose actor email; it should expose safe actor identity.
    const actorEmails = JSON.stringify(dashboard.recentActivity).toLowerCase();
    assert.equal(actorEmails.includes('@test.local'), false);

    const detail = expect(
      await request(app)
        .get(`/api/homeowner/projects/${fixture.project.id}/detail`)
        .set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(detail.agreement.status, 'accepted');
    assert.equal(detail.agreement.homeownerFeeRate, 0.05);
    assert.equal(detail.agreement.contractorFeeRate, 0.1);
    assert.equal(detail.project.feeSnapshot.homeownerFeeRate, 0.05);
    assert.equal(detail.milestones.length, 2);
    assert.ok(Array.isArray(detail.history));
    assert.equal(detail.project.contractor.upiId, fixture.contractor.profile.upiId);

    expect(
      await request(app)
        .get(`/api/homeowner/projects/${fixture.project.id}/detail`)
        .set('Cookie', other.cookies),
      404
    );
    expect(
      await request(app)
        .get(`/api/homeowner/projects/${fixture.project.id}/detail`)
        .set('Cookie', fixture.contractor.cookies),
      403
    );
  });

  test('project contractor UPI is shown only to the project homeowner', async () => {
    const fixture = await projectFixture({ prefix: 'upi' });
    const otherHomeowner = await createHomeowner({ email: 'upi-other-home@test.local' });
    const otherFixture = await projectFixture({ prefix: 'upi-other' });

    const detail = expect(
      await request(app)
        .get(`/api/homeowner/projects/${fixture.project.id}/detail`)
        .set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(detail.project.contractor.upiId, 'contractor@upi');

    const ownOther = expect(
      await request(app)
        .get(`/api/homeowner/projects/${otherFixture.project.id}/detail`)
        .set('Cookie', otherHomeowner.cookies),
      404
    );
    assert.equal(ownOther.project?.contractor?.upiId, undefined);

    const payments = expect(
      await request(app).get('/api/homeowner/payments').set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.ok(
      payments.payments.every((payment) =>
        payment.projectId !== fixture.project.id || payment.contractorUpiId === 'contractor@upi'
      )
    );

    const asContractor = expect(
      await request(app).get('/api/contractor/me').set('Cookie', fixture.contractor.cookies),
      200
    );
    // Contractor self view may include own UPI, but never adminNotes.
    assert.equal(asContractor.contractor.upiId, 'contractor@upi');
    assert.equal(Object.hasOwn(asContractor.contractor, 'adminNotes'), false);
  });

  test('payments and fees are owner-isolated and never presented as contractor-confirmed', async () => {
    const fixture = await projectFixture({ prefix: 'finance' });
    const other = await createHomeowner({ email: 'finance-other@test.local' });
    const recorded = await recordPayment(fixture, 1, 'UPI-FINANCE-001');

    const payments = expect(
      await request(app).get('/api/homeowner/payments').set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(payments.payments.length, 1);
    assert.equal(payments.payments[0].id, recorded.payment.id);
    assert.equal(payments.payments[0].projectId, fixture.project.id);
    assert.equal(payments.payments[0].upiRef, 'UPI-FINANCE-001');
    assert.equal(payments.payments[0].confirmation, null);
    assert.equal(payments.payments[0].confirmationStatus, 'pending');

    const fees = expect(
      await request(app).get('/api/homeowner/fees').set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(fees.fees.length, 2);
    assert.deepEqual(
      fees.fees.map((fee) => fee.status),
      ['recorded', 'recorded']
    );
    assert.ok(fees.fees.every((fee) => fee.correctsId === null));

    const otherPayments = expect(
      await request(app).get('/api/homeowner/payments').set('Cookie', other.cookies),
      200
    );
    const otherFees = expect(
      await request(app).get('/api/homeowner/fees').set('Cookie', other.cookies),
      200
    );
    assert.equal(otherPayments.payments.length, 0);
    assert.equal(otherFees.fees.length, 0);
  });
});

describe('Phase 6 saved contractors and messaging', () => {
  test('saved contractors are idempotent, public-safe, and restricted to eligible profiles', async () => {
    const fixture = await projectFixture({ prefix: 'saved' });
    const profileId = fixture.contractor.profile.id;

    const first = expect(
      await request(app)
        .post(`/api/homeowner/saved-contractors/${profileId}`)
        .set('Cookie', fixture.homeowner.cookies),
      200
    );
    const second = expect(
      await request(app)
        .post(`/api/homeowner/saved-contractors/${profileId}`)
        .set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(second.contractor.id, first.contractor.id);
    assert.equal(await prisma.savedContractor.count({ where: { homeownerId: fixture.homeowner.user.id } }), 1);

    const listed = expect(
      await request(app).get('/api/homeowner/saved-contractors').set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(listed.contractors.length, 1);
    for (const field of CONTRACTOR_PRIVATE_FIELDS) {
      assert.equal(listed.contractors[0].contractor[field], undefined, field);
    }

    const publicContractor = expect(
      await request(app).get(`/api/public/contractors/${profileId}`),
      200
    ).contractor;
    for (const field of CONTRACTOR_PRIVATE_FIELDS) {
      assert.equal(publicContractor[field], undefined, field);
    }

    const hidden = await prisma.contractorProfile.create({
      data: {
        businessName: 'Not Approved Interiors',
        areasServed: ['Nowhere'],
        specialities: [],
        status: 'active',
        approvalStatus: 'pending',
        verificationLevel: 1,
      },
    });
    expect(
      await request(app)
        .post(`/api/homeowner/saved-contractors/${hidden.id}`)
        .set('Cookie', fixture.homeowner.cookies),
      404
    );

    const removed = expect(
      await request(app)
        .delete(`/api/homeowner/saved-contractors/${profileId}`)
        .set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(removed.removed, true);
  });

  test('message contractor ids are profile ids, stored as user ids, and reads are explicit', async () => {
    const fixture = await projectFixture({ prefix: 'message' });
    const other = await createHomeowner({ email: 'message-other@test.local' });

    const created = expect(
      await request(app)
        .post('/api/homeowner/messages')
        .set('Cookie', fixture.homeowner.cookies)
        .send({
          contractorId: fixture.contractor.profile.id,
          projectId: fixture.project.id,
          subject: 'Kitchen question',
          body: 'Can you confirm the material grade?',
        }),
      201
    ).thread;
    assert.equal(created.contractorId, fixture.contractor.user.id);
    const stored = await prisma.messageThread.findUnique({ where: { id: created.id } });
    assert.equal(stored.contractorId, fixture.contractor.user.id);

    // A linked User id is not a valid public contractor identifier.
    expect(
      await request(app)
        .post('/api/homeowner/messages')
        .set('Cookie', fixture.homeowner.cookies)
        .send({
          contractorId: fixture.contractor.user.id,
          subject: 'Wrong id',
          body: 'This should be rejected',
        }),
      404
    );

    const noLogin = await prisma.contractorProfile.create({
      data: {
        businessName: 'No Login Interiors',
        areasServed: ['Test Area'],
        specialities: [],
        status: 'active',
        approvalStatus: 'approved',
        verificationLevel: 1,
        approvedSnapshot: { businessName: 'No Login Interiors' },
      },
    });
    expect(
      await request(app)
        .post('/api/homeowner/messages')
        .set('Cookie', fixture.homeowner.cookies)
        .send({
          contractorId: noLogin.id,
          subject: 'No account',
          body: 'This should be rejected',
        }),
      409
    );

    await prisma.message.create({
      data: {
        threadId: created.id,
        senderId: fixture.contractor.user.id,
        body: 'Contractor reply awaiting your review',
      },
    });

    const beforeRead = expect(
      await request(app)
        .get(`/api/homeowner/messages/${created.id}`)
        .set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(beforeRead.unreadCount, 1);
    assert.equal(beforeRead.messages.at(-1).isRead, false);
    const stillUnread = await prisma.message.findFirst({
      where: { threadId: created.id, senderId: fixture.contractor.user.id },
    });
    assert.equal(stillUnread.readAt, null);

    expect(
      await request(app)
        .get(`/api/homeowner/messages/${created.id}`)
        .set('Cookie', other.cookies),
      404
    );

    const marked = expect(
      await request(app)
        .post(`/api/homeowner/messages/${created.id}/read`)
        .set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(marked.marked, 1);
    assert.equal(marked.thread.unreadCount, 0);

    const reply = expect(
      await request(app)
        .post(`/api/homeowner/messages/${created.id}`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ body: 'Thank you, please use BWR grade.' }),
      201
    );
    assert.equal(reply.thread.messages.at(-1).body, 'Thank you, please use BWR grade.');
  });

  test('contractors can access their own message threads and notifications through contractor routes', async () => {
    const fixture = await projectFixture({ prefix: 'conmsg' });
    const other = await createContractorActor('conmsg-other@test.local', 'Other Msg Contractor');

    const created = expect(
      await request(app)
        .post('/api/homeowner/messages')
        .set('Cookie', fixture.homeowner.cookies)
        .send({
          contractorId: fixture.contractor.profile.id,
          projectId: fixture.project.id,
          subject: 'Contractor inbox',
          body: 'Hello contractor',
        }),
      201
    ).thread;

    const contractorList = expect(
      await request(app).get('/api/contractor/messages').set('Cookie', fixture.contractor.cookies),
      200
    );
    assert.ok(contractorList.threads.some((thread) => thread.id === created.id));

    const contractorDetail = expect(
      await request(app)
        .get(`/api/contractor/messages/${created.id}`)
        .set('Cookie', fixture.contractor.cookies),
      200
    );
    assert.equal(contractorDetail.id, created.id);
    assert.equal(contractorDetail.unreadCount, 1);

    expect(
      await request(app)
        .get(`/api/contractor/messages/${created.id}`)
        .set('Cookie', other.cookies),
      404
    );

    const reply = expect(
      await request(app)
        .post(`/api/contractor/messages/${created.id}`)
        .set('Cookie', fixture.contractor.cookies)
        .send({ body: 'Contractor reply' }),
      201
    );
    assert.equal(reply.thread.messages.at(-1).senderId, fixture.contractor.user.id);

    const marked = expect(
      await request(app)
        .post(`/api/contractor/messages/${created.id}/read`)
        .set('Cookie', fixture.contractor.cookies),
      200
    );
    assert.equal(marked.marked, 1);

    const notifications = expect(
      await request(app).get('/api/contractor/notifications').set('Cookie', fixture.contractor.cookies),
      200
    );
    assert.ok(Array.isArray(notifications.items));
    // message notification links must be role-valid
    for (const item of notifications.items) {
      if (item.entityType === 'message_thread') {
        assert.match(item.link, /^\/contractor\/messages\//);
      }
    }
  });
});

describe('Phase 6 notifications and reviews', () => {
  test('notifications are recipient-scoped, readable, preferences-aware, and internally dispatched', async () => {
    const fixture = await projectFixture({ prefix: 'notify' });
    const other = await createHomeowner({ email: 'notify-other@test.local' });
    const notification = await prisma.notification.create({
      data: {
        recipientId: fixture.homeowner.user.id,
        type: 'manual_test',
        title: 'Internal test notice',
        body: 'Only this homeowner should see it.',
        entityType: 'user',
        entityId: fixture.homeowner.user.id,
      },
    });

    const listed = expect(
      await request(app).get('/api/homeowner/notifications').set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(listed.items.length, 1);
    assert.equal(listed.unreadCount, 1);
    const otherList = expect(
      await request(app).get('/api/homeowner/notifications').set('Cookie', other.cookies),
      200
    );
    assert.equal(otherList.items.length, 0);

    const marked = expect(
      await request(app)
        .post(`/api/homeowner/notifications/${notification.id}/read`)
        .set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(marked.notification.isUnread, false);
    const afterRead = expect(
      await request(app).get('/api/homeowner/notifications').set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(afterRead.unreadCount, 0);

    const prefs = expect(
      await request(app)
        .put('/api/homeowner/notifications/preferences')
        .set('Cookie', fixture.homeowner.cookies)
        .send({ inApp: false, milestones: false, issues: false, payments: false }),
      200
    );
    assert.deepEqual(prefs.preferences, {
      inApp: false,
      milestones: false,
      issues: false,
      payments: false,
    });
    const storedPrefs = expect(
      await request(app)
        .get('/api/homeowner/notifications/preferences')
        .set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(storedPrefs.preferences.inApp, false);

    expect(
      await request(app)
        .post(`/api/contractor/projects/${fixture.project.id}/issues`)
        .set('Cookie', fixture.contractor.cookies)
        .send({ title: 'Preference check', description: 'Issue notification should be suppressed' }),
      201
    );
    assert.equal(
      await prisma.notification.count({
        where: { recipientId: fixture.homeowner.user.id, type: 'issue_raised' },
      }),
      0
    );
    assert.ok(
      await prisma.notification.findFirst({
        where: { recipientId: fixture.admin.user.id, type: 'issue_raised' },
      })
    );
  });

  test('reviews are eligibility-gated, moderated, immutable once published, and publicly filtered', async () => {
    const fixture = await projectFixture({ prefix: 'review', projectStatus: 'completed' });

    const eligible = expect(
      await request(app).get('/api/homeowner/reviews/eligible').set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(eligible.projects.length, 1);
    assert.equal(eligible.projects[0].id, fixture.project.id);

    const publicBefore = expect(
      await request(app).get(`/api/public/contractors/${fixture.contractor.profile.id}/reviews`),
      200
    );
    assert.deepEqual(publicBefore.reviews, []);
    assert.equal(publicBefore.totalReviews, 0);
    assert.equal(publicBefore.averageRating, 0);

    const created = expect(
      await request(app)
        .post('/api/homeowner/reviews')
        .set('Cookie', fixture.homeowner.cookies)
        .send({ projectId: fixture.project.id, rating: 4, comment: 'Good work overall' }),
      201
    ).review;
    assert.equal(created.status, 'pending');
    assert.ok(created.submittedAt);
    assert.ok(
      await prisma.auditLog.findFirst({ where: { action: 'review.submitted', targetId: created.id } })
    );
    assert.ok(
      await prisma.notification.findFirst({
        where: { recipientId: fixture.admin.user.id, type: 'review_pending' },
      })
    );

    expect(
      await request(app)
        .post('/api/homeowner/reviews')
        .set('Cookie', fixture.homeowner.cookies)
        .send({ projectId: fixture.project.id, rating: 5, comment: 'Duplicate' }),
      409
    );

    const updated = expect(
      await request(app)
        .put(`/api/homeowner/reviews/${created.id}`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ rating: 5, comment: 'Excellent work' }),
      200
    ).review;
    assert.equal(updated.rating, 5);
    assert.equal(updated.status, 'pending');

    expect(
      await request(app)
        .post(`/api/admin/reviews/${created.id}/decision`)
        .set('Cookie', fixture.admin.cookies)
        .send({ decision: 'published', reason: '' }),
      200
    );
    expect(
      await request(app)
        .put(`/api/homeowner/reviews/${created.id}`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ rating: 2, comment: 'Should not be allowed' }),
      409
    );

    const publicAfter = expect(
      await request(app).get(`/api/public/contractors/${fixture.contractor.profile.id}/reviews`),
      200
    );
    assert.equal(publicAfter.totalReviews, 1);
    assert.equal(publicAfter.averageRating, 5);
    assert.equal(publicAfter.reviews[0].comment, 'Excellent work');
    for (const field of [...CONTRACTOR_PRIVATE_FIELDS, 'homeownerId', 'status', 'moderationReason']) {
      assert.equal(publicAfter.reviews[0][field], undefined, field);
    }
    assert.ok(!JSON.stringify(publicAfter).includes('contractor@upi'));
  });
});

describe('Phase 6/7 direct UPI confirmations', () => {
  test('contractor confirmation is idempotent and never mutates Payment or Fee rows', async () => {
    const fixture = await projectFixture({ prefix: 'confirm' });
    const recorded = await recordPayment(fixture, 1, 'UPI-CONFIRM-001');
    const paymentId = recorded.payment.id;

    assert.ok(
      await prisma.notification.findFirst({
        where: { recipientId: fixture.contractor.user.id, type: 'payment_recorded' },
      })
    );

    const beforePayment = await prisma.payment.findUnique({ where: { id: paymentId } });
    const beforeFees = await prisma.fee.findMany({
      where: { paymentId },
      orderBy: { payerRole: 'asc' },
    });
    const other = await createContractorActor('confirm-other@test.local', 'Other Confirm Interiors');

    expect(
      await request(app)
        .post(`/api/contractor/payments/${paymentId}/confirm`)
        .set('Cookie', other.cookies)
        .send({ note: 'Not my project' }),
      404
    );
    expect(
      await request(app)
        .post(`/api/contractor/payments/${paymentId}/confirm`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ note: 'Wrong role' }),
      403
    );

    const first = expect(
      await request(app)
        .post(`/api/contractor/payments/${paymentId}/confirm`)
        .set('Cookie', fixture.contractor.cookies)
        .send({ note: 'Reference matched' }),
      200
    );
    assert.equal(first.created, true);
    assert.equal(first.confirmation.note, 'Reference matched');

    const second = expect(
      await request(app)
        .post(`/api/contractor/payments/${paymentId}/confirm`)
        .set('Cookie', fixture.contractor.cookies)
        .send({ note: 'Duplicate attempt' }),
      200
    );
    assert.equal(second.created, false);
    assert.equal(second.confirmation.id, first.confirmation.id);
    assert.equal(await prisma.paymentConfirmation.count({ where: { paymentId } }), 1);

    const afterPayment = await prisma.payment.findUnique({ where: { id: paymentId } });
    const afterFees = await prisma.fee.findMany({
      where: { paymentId },
      orderBy: { payerRole: 'asc' },
    });
    assert.equal(money(afterPayment.amount), money(beforePayment.amount));
    assert.equal(afterPayment.status, beforePayment.status);
    assert.equal(afterPayment.upiRef, beforePayment.upiRef);
    assert.deepEqual(
      afterFees.map((fee) => [fee.id, money(fee.amount), fee.status]),
      beforeFees.map((fee) => [fee.id, money(fee.amount), fee.status])
    );

    const contractorPayments = expect(
      await request(app).get('/api/contractor/payments').set('Cookie', fixture.contractor.cookies),
      200
    );
    assert.equal(contractorPayments.payments.length, 1);
    assert.equal(contractorPayments.payments[0].upiRef, 'UPI-CONFIRM-001');
    assert.equal(contractorPayments.payments[0].confirmationStatus, 'confirmed');
  });
});

describe('Phase 7 admin access, users, and verification', () => {
  test('dashboard and user management are admin-only, safe, and audited', async () => {
    const fixture = await projectFixture({ prefix: 'adminuser' });

    const dashboard = expect(
      await request(app).get('/api/admin/dashboard').set('Cookie', fixture.admin.cookies),
      200
    );
    assert.equal(dashboard.users, 3);
    assert.equal(dashboard.homeowners, 1);
    assert.equal(dashboard.contractors, 1);
    assert.equal(dashboard.activeProjects, 0);
    assert.equal(dashboard.paymentRecords, 0);

    const users = expect(
      await request(app).get('/api/admin/users?role=homeowner').set('Cookie', fixture.admin.cookies),
      200
    );
    assert.equal(users.users.length, 1);
    assert.equal(users.users[0].passwordHash, undefined);

    const detail = expect(
      await request(app)
        .get(`/api/admin/users/${fixture.homeowner.user.id}`)
        .set('Cookie', fixture.admin.cookies),
      200
    );
    assert.equal(detail.user.email, fixture.homeowner.user.email);
    assert.equal(detail.user.passwordHash, undefined);

    expect(
      await request(app)
        .post(`/api/admin/users/${fixture.admin.user.id}/status`)
        .set('Cookie', fixture.admin.cookies)
        .send({ status: 'suspended', reason: 'Self suspension' }),
      400
    );
    expect(
      await request(app)
        .post(`/api/admin/users/${fixture.homeowner.user.id}/status`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ status: 'suspended', reason: 'Not allowed' }),
      403
    );

    const changed = expect(
      await request(app)
        .post(`/api/admin/users/${fixture.homeowner.user.id}/status`)
        .set('Cookie', fixture.admin.cookies)
        .send({ status: 'suspended', reason: 'Temporary review' }),
      200
    );
    assert.equal(changed.user.status, 'suspended');
    assert.ok(
      await prisma.auditLog.findFirst({
        where: {
          action: 'user.status_changed',
          targetId: fixture.homeowner.user.id,
          actorId: fixture.admin.user.id,
        },
      })
    );
    assert.ok(
      await prisma.notification.findFirst({
        where: { recipientId: fixture.homeowner.user.id, type: 'account_status_changed' },
      })
    );

    const filtered = expect(
      await request(app)
        .get('/api/admin/users')
        .query({ status: 'suspended', search: 'adminuser-homeowner' })
        .set('Cookie', fixture.admin.cookies),
      200
    );
    assert.equal(filtered.users.length, 1);
  });

  test('verification queue exposes private data only to admins and decisions are fully recorded', async () => {
    const fixture = await projectFixture({ prefix: 'verify' });
    const contractorId = fixture.contractor.profile.id;
    await prisma.contractorProfile.update({
      where: { id: contractorId },
      data: { approvalStatus: 'pending', verificationLevel: 0, approvedSnapshot: null },
    });
    await prisma.portfolioItem.create({
      data: {
        contractorId,
        kind: 'id',
        url: 'private/id-proof.png',
        storagePath: 'private-uploads/id-proof.png',
        mimeType: 'image/png',
        size: 10,
        caption: 'Identity document',
        approvalStatus: 'pending',
        approvedSnapshot: { url: 'private/id-proof.png', caption: 'Identity document' },
      },
    });

    expect(
      await request(app)
        .get('/api/admin/verification/contractors')
        .set('Cookie', fixture.homeowner.cookies),
      403
    );

    const queue = expect(
      await request(app)
        .get('/api/admin/verification/contractors?status=pending')
        .set('Cookie', fixture.admin.cookies),
      200
    );
    const queued = queue.contractors.find((item) => item.id === contractorId);
    assert.ok(queued);
    assert.equal(queued.phone, '9000000000');
    assert.equal(queued.upiId, 'contractor@upi');
    assert.equal(queued.udyamNumber, 'UDYAM-TEST');
    assert.equal(queued.documents.length, 1);
    assert.equal(queued.documents[0].kind, 'id');
    assert.equal(queued.documents[0].storagePath, undefined);

    const decided = expect(
      await request(app)
        .post(`/api/admin/verification/contractors/${contractorId}`)
        .set('Cookie', fixture.admin.cookies)
        .send({
          level: 2,
          decision: 'approved',
          checklist: { identity: true, documents: true },
          notes: 'Documents verified',
        }),
      200
    );
    assert.equal(decided.review.decision, 'approved');
    assert.equal(decided.review.level, 2);
    assert.equal(decided.contractor.approvalStatus, 'approved');
    assert.equal(decided.contractor.verificationLevel, 2);

    assert.ok(
      await prisma.verificationReview.findFirst({ where: { contractorId, decision: 'approved' } })
    );
    assert.ok(
      await prisma.auditLog.findFirst({
        where: { action: 'verification.decision', targetId: contractorId },
      })
    );
    assert.ok(
      await prisma.statusHistory.findFirst({
        where: { entityType: 'verification', entityId: contractorId },
      })
    );
    assert.ok(
      await prisma.notification.findFirst({
        where: { recipientId: fixture.contractor.user.id, type: 'verification_decision' },
      })
    );

    const history = expect(
      await request(app)
        .get(`/api/admin/verification/${contractorId}/history`)
        .set('Cookie', fixture.admin.cookies),
      200
    );
    assert.equal(history.reviews.length, 1);
    assert.ok(history.history.length >= 1);
  });
});

describe('Phase 7 project, payment, and issue operations', () => {
  test('admin project detail, payment filters, and fee filters keep private proof paths hidden', async () => {
    const fixture = await projectFixture({ prefix: 'detail' });
    await addProof(fixture.milestones[0].id, fixture.contractor.user.id);
    const recorded = await recordPayment(fixture, 1, 'UPI-DETAIL-001');

    expect(
      await request(app)
        .get(`/api/admin/projects/${fixture.project.id}/detail`)
        .set('Cookie', fixture.contractor.cookies),
      403
    );

    const detail = expect(
      await request(app)
        .get(`/api/admin/projects/${fixture.project.id}/detail`)
        .set('Cookie', fixture.admin.cookies),
      200
    );
    assert.equal(detail.agreement.status, 'accepted');
    assert.equal(detail.milestones[0].proofs[0].storagePath, undefined);
    assert.equal(detail.payments.length, 1);
    assert.equal(detail.fees.length, 2);

    const payments = expect(
      await request(app)
        .get('/api/admin/payments')
        .query({ upiRef: 'UPI-DETAIL-001', status: 'received' })
        .set('Cookie', fixture.admin.cookies),
      200
    );
    assert.equal(payments.payments.length, 1);
    assert.equal(payments.payments[0].id, recorded.payment.id);

    const fees = expect(
      await request(app)
        .get('/api/admin/fees')
        .query({ payerRole: 'homeowner', status: 'recorded' })
        .set('Cookie', fixture.admin.cookies),
      200
    );
    assert.equal(fees.fees.length, 1);
    assert.equal(fees.fees[0].payerRole, 'homeowner');
    assert.equal(fees.fees[0].projectId, fixture.project.id);
  });

  test('admin project detail exposes click-to-chat numbers while homeowner project detail does not', async () => {
    const fixture = await projectFixture({ prefix: 'contact' });
    await prisma.brief.update({
      where: { id: fixture.brief.id },
      data: { phone: '9876543210' },
    });

    const adminDetail = expect(
      await request(app)
        .get(`/api/admin/projects/${fixture.project.id}/detail`)
        .set('Cookie', fixture.admin.cookies),
      200
    );
    assert.equal(adminDetail.project.contractor.phone, fixture.contractor.profile.phone);
    assert.equal(adminDetail.project.homeowner.phone, '9876543210');

    const homeownerDetail = expect(
      await request(app)
        .get(`/api/homeowner/projects/${fixture.project.id}/detail`)
        .set('Cookie', fixture.homeowner.cookies),
      200
    );
    assert.equal(homeownerDetail.project.contractor.phone, undefined);
    assert.equal(homeownerDetail.project.homeowner.phone, undefined);
  });

  test('issue decisions require reasons, freeze affected work, and do not mutate money records', async () => {
    const fixture = await projectFixture({
      prefix: 'issue',
      milestoneStatuses: ['submitted', 'approved'],
    });
    const [submitted, approved] = fixture.milestones;
    await addProof(submitted.id, fixture.contractor.user.id);

    const issue = expect(
      await request(app)
        .post(`/api/homeowner/projects/${fixture.project.id}/issues`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({
          title: 'Material mismatch',
          description: 'Delivered material differs from the agreed scope',
          milestoneId: submitted.id,
        }),
      201
    ).issue;
    const admins = expect(
      await request(app).get('/api/admin/users?role=admin').set('Cookie', fixture.admin.cookies),
      200
    );
    const adminId = admins.users[0].id;

    const assigned = expect(
      await request(app)
        .post(`/api/admin/issues/${issue.id}/assign`)
        .set('Cookie', fixture.admin.cookies)
        .send({ adminId }),
      200
    );
    assert.equal(assigned.issue.assignedAdminId, adminId);
    assert.ok(
      await prisma.auditLog.findFirst({ where: { action: 'issue.assigned', targetId: issue.id } })
    );

    expect(
      await request(app)
        .post(`/api/admin/issues/${issue.id}/decision`)
        .set('Cookie', fixture.admin.cookies)
        .send({ decision: 'fix_recheck', reason: '' }),
      400
    );
    expect(
      await request(app)
        .post(`/api/admin/issues/${issue.id}/decision`)
        .set('Cookie', fixture.admin.cookies)
        .send({ decision: 'part_payment', reason: 'Partial credit' }),
      400
    );

    expect(
      await request(app)
        .post(`/api/homeowner/milestones/${submitted.id}/approve`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ reason: 'Trying to bypass issue' }),
      409
    );

    expect(
      await request(app)
        .post(`/api/admin/issues/${issue.id}/resolve`)
        .set('Cookie', fixture.admin.cookies)
        .send({ status: 'resolved', resolution: 'Replacement delivered' }),
      200
    );
    expect(
      await request(app)
        .post(`/api/homeowner/milestones/${submitted.id}/approve`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ reason: 'Issue resolved' }),
      200
    );

    const projectIssue = expect(
      await request(app)
        .post(`/api/contractor/projects/${fixture.project.id}/issues`)
        .set('Cookie', fixture.contractor.cookies)
        .send({ title: 'Payment hold', description: 'Agreement on amount is still pending' }),
      201
    ).issue;
    assert.equal(projectIssue.milestoneId, null);

    expect(
      await request(app)
        .post(`/api/homeowner/milestones/${approved.id}/payment`)
        .set('Cookie', fixture.homeowner.cookies)
        .send({ amount: 150000, upiRef: 'UPI-ISSUE-FROZEN', feeAcknowledged: true }),
      409
    );

    const decided = expect(
      await request(app)
        .post(`/api/admin/issues/${projectIssue.id}/decision`)
        .set('Cookie', fixture.admin.cookies)
        .send({ decision: 'part_payment', reason: 'Partial stage acceptance', amount: 5000 }),
      200
    );
    assert.equal(decided.issue.decision, 'part_payment');
    assert.equal(decided.issue.decisionReason, 'Partial stage acceptance');
    assert.equal(decided.issue.status, 'resolved');

    assert.equal(await prisma.payment.count({ where: { milestoneId: approved.id } }), 0);
    assert.equal(await prisma.fee.count(), 0);
    assert.equal((await prisma.milestone.findUnique({ where: { id: approved.id } })).status, 'approved');
    assert.ok(
      await prisma.auditLog.findFirst({
        where: { action: 'issue.decision', targetId: projectIssue.id },
      })
    );
    assert.ok(
      await prisma.statusHistory.findFirst({
        where: { entityType: 'issue', entityId: projectIssue.id },
      })
    );
    assert.equal(
      await prisma.notification.count({
        where: { recipientId: fixture.homeowner.user.id, type: 'issue_decision' },
      }),
      1
    );
    assert.equal(
      await prisma.notification.count({
        where: { recipientId: fixture.contractor.user.id, type: 'issue_decision' },
      }),
      1
    );
  });
});

describe('Phase 7 settings, audit logs, and reports', () => {
  test('settings are allowlisted and audited, and fee reports distinguish proposal, record, and collection', async () => {
    const fixture = await projectFixture({ prefix: 'report' });

    const settings = expect(
      await request(app).get('/api/admin/settings').set('Cookie', fixture.admin.cookies),
      200
    );
    assert.equal(settings.settings.length, 6);
    assert.equal(settings.settings.find((item) => item.key === 'proposedFeeDefaults').source, 'default');
    assert.equal(settings.settings.find((item) => item.key === 'homeownerFeeRate').value, 0);
    assert.equal(settings.settings.find((item) => item.key === 'homeownerFeeRate').source, 'default');
    assert.equal(settings.settings.find((item) => item.key === 'contractorFeeRate').value, 0.1);
    assert.equal(settings.settings.find((item) => item.key === 'contractorFeeRate').source, 'default');

    expect(
      await request(app)
        .put('/api/admin/settings')
        .set('Cookie', fixture.admin.cookies)
        .send({ settings: [{ key: 'databasePassword', value: 'nope' }] }),
      400
    );
    expect(
      await request(app)
        .put('/api/admin/settings')
        .set('Cookie', fixture.homeowner.cookies)
        .send({ settings: [{ key: 'operationalNotes', value: 'Not allowed' }] }),
      403
    );

    const updated = expect(
      await request(app)
        .put('/api/admin/settings')
        .set('Cookie', fixture.admin.cookies)
        .send({
          settings: [
            {
              key: 'proposedFeeDefaults',
              value: {
                homeownerFeeRate: 0.06,
                contractorFeeRate: 0.11,
                disclosure: 'Proposed terms only; display-only.',
              },
            },
          ],
        }),
      200
    );
    assert.equal(updated.settings[0].value.homeownerFeeRate, 0.06);
    assert.equal(money(fixture.agreement.homeownerFeeRate), 0.05);
    assert.equal(await prisma.fee.count(), 0);

    const audit = expect(
      await request(app)
        .put('/api/admin/settings')
        .set('Cookie', fixture.admin.cookies)
        .send({ settings: [{ key: 'approvalWindowDays', value: 10 }] }),
      200
    );
    assert.equal(audit.settings[0].value, 10);
    const auditLogs = expect(
      await request(app)
        .get('/api/admin/audit-logs')
        .query({
          actorId: fixture.admin.user.id,
          action: 'settings.updated',
          targetType: 'platform_setting',
          from: new Date(Date.now() - 60000).toISOString(),
        })
        .set('Cookie', fixture.admin.cookies),
      200
    );
    assert.equal(auditLogs.items.length, 2);
    assert.ok(auditLogs.items[0].actorEmail);

    const reportBefore = expect(
      await request(app)
        .get('/api/admin/reports?report=fees')
        .set('Cookie', fixture.admin.cookies),
      200
    );
    assert.equal(reportBefore.totals.proposedAmount, 0);
    assert.equal(reportBefore.totals.recordedAmount, 0);

    const recorded = await recordPayment(fixture, 1, 'UPI-REPORT-001');
    const unconfirmed = expect(
      await request(app)
        .get('/api/admin/reports?report=fees')
        .set('Cookie', fixture.admin.cookies),
      200
    );
    assert.equal(unconfirmed.totals.proposedAmount, 22500);
    assert.equal(unconfirmed.totals.recordedAmount, 22500);
    assert.equal(unconfirmed.totals.confirmedCollectedAmount, 0);
    assert.equal(unconfirmed.totals.unconfirmedRecordedAmount, 22500);

    expect(
      await request(app)
        .post(`/api/contractor/payments/${recorded.payment.id}/confirm`)
        .set('Cookie', fixture.contractor.cookies)
        .send({ note: 'Collected directly by UPI' }),
      200
    );
    const confirmed = expect(
      await request(app)
        .get('/api/admin/reports?report=fees')
        .set('Cookie', fixture.admin.cookies),
      200
    );
    assert.equal(confirmed.totals.confirmedCollectedAmount, 22500);
    assert.equal(confirmed.totals.unconfirmedRecordedAmount, 0);
    assert.match(confirmed.note, /not confirmed collections/i);

    for (const report of ['onboarding', 'projects', 'issues', 'payments', 'users', 'bottlenecks']) {
      const result = expect(
        await request(app)
          .get('/api/admin/reports')
          .query({ report })
          .set('Cookie', fixture.admin.cookies),
        200
      );
      assert.equal(result.report, report);
    }
  });
});
