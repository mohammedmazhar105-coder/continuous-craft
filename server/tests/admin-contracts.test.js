import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { createAdmin, createHomeowner, resetDb } from './helpers.js';

beforeEach(async () => {
  await resetDb();
});

const password = 'TestPassword123!';

function expect(response, status) {
  assert.equal(response.status, status, `${response.body?.error || ''} ${response.text || ''}`);
  return response.body;
}

async function contractorActor(email, approvalStatus = 'pending') {
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await bcrypt.hash(password, 12),
      role: 'contractor',
      status: 'active',
      name: 'Contract actor',
    },
  });
  const profile = await prisma.contractorProfile.create({
    data: {
      userId: user.id,
      businessName: 'Contract Interiors',
      areasServed: ['Test Area'],
      specialities: ['Modular kitchens'],
      verificationLevel: 1,
      status: 'active',
      approvalStatus,
      approvedSnapshot: { businessName: 'Contract Interiors' },
    },
  });
  const login = await request(app).post('/api/auth/login').send({ email, password });
  expect(login, 200);
  return { user, profile, cookies: login.headers['set-cookie'] };
}

async function issueFixture() {
  const homeowner = await createHomeowner({ email: 'contract-issue-homeowner@test.local' });
  const contractor = await contractorActor('contract-issue-contractor@test.local', 'approved');
  const brief = await prisma.brief.create({
    data: {
      homeownerId: homeowner.user.id,
      title: 'Issue project',
      status: 'closed',
    },
  });
  const quote = await prisma.quote.create({
    data: {
      briefId: brief.id,
      contractorId: contractor.profile.id,
      amount: 100000,
      labourCost: 40000,
      materialCost: 60000,
      scope: 'Issue scope',
      approvalStatus: 'approved',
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
  const issue = await prisma.issue.create({
    data: {
      projectId: project.id,
      raisedById: homeowner.user.id,
      title: 'Finish mismatch',
      description: 'Finish does not match the approved sample.',
    },
  });
  return { issue };
}

async function reviewFixture() {
  const admin = await createAdmin({ email: 'contract-review-admin@test.local' });
  const homeowner = await createHomeowner({ email: 'contract-review-homeowner@test.local' });
  const contractor = await contractorActor('contract-review-contractor@test.local', 'approved');
  const brief = await prisma.brief.create({
    data: {
      homeownerId: homeowner.user.id,
      title: 'Review project',
      status: 'closed',
    },
  });
  const quote = await prisma.quote.create({
    data: {
      briefId: brief.id,
      contractorId: contractor.profile.id,
      amount: 100000,
      labourCost: 40000,
      materialCost: 60000,
      scope: 'Review scope',
      approvalStatus: 'approved',
    },
  });
  const project = await prisma.project.create({
    data: {
      briefId: brief.id,
      quoteId: quote.id,
      contractorId: contractor.profile.id,
      homeownerId: homeowner.user.id,
      status: 'completed',
      completedAt: new Date(),
    },
  });
  return { admin, homeowner, contractor, project };
}

describe('admin decision API contract', () => {
  test('verification decisions use the server enum values, never the legacy client values', async () => {
    const admin = await createAdmin({ email: 'contract-verification-admin@test.local' });
    const legacy = await contractorActor('contract-verification-legacy@test.local');
    const current = await contractorActor('contract-verification-current@test.local');

    expect(
      await request(app)
        .post(`/api/admin/verification/contractors/${legacy.profile.id}`)
        .set('Cookie', admin.cookies)
        .send({ level: 1, decision: 'approve', checklist: {}, notes: '' }),
      400
    );

    const approved = expect(
      await request(app)
        .post(`/api/admin/verification/contractors/${current.profile.id}`)
        .set('Cookie', admin.cookies)
        .send({ level: 1, decision: 'approved', checklist: {}, notes: '' }),
      200
    );
    assert.equal(approved.review.decision, 'approved');

    const review = await prisma.verificationReview.findFirst({ where: { contractorId: current.profile.id } });
    assert.equal(review.decision, 'approved');
  });

  test('issue decisions use the server enum values, never the legacy client values', async () => {
    const admin = await createAdmin({ email: 'contract-issue-admin@test.local' });
    const { issue } = await issueFixture();

    expect(
      await request(app)
        .post(`/api/admin/issues/${issue.id}/decision`)
        .set('Cookie', admin.cookies)
        .send({ decision: 'fix_and_recheck', reason: 'Please fix' }),
      400
    );

    const decided = expect(
      await request(app)
        .post(`/api/admin/issues/${issue.id}/decision`)
        .set('Cookie', admin.cookies)
        .send({ decision: 'fix_recheck', reason: 'Please fix' }),
      200
    );
    assert.equal(decided.issue.decision, 'fix_recheck');
  });
});

describe('admin review moderation through the API', () => {
  test('an admin can queue, publish and reject reviews, and published reviews become public', async () => {
    const { admin, homeowner, contractor } = await reviewFixture();

    const submitted = expect(
      await request(app)
        .post('/api/homeowner/reviews')
        .set('Cookie', homeowner.cookies)
        .send({ projectId: (await prisma.project.findFirst({ where: { homeownerId: homeowner.user.id } })).id, contractorId: contractor.profile.id, rating: 5, comment: 'Excellent work' }),
      201
    );
    assert.equal(submitted.review.status, 'pending');

    const adminNotification = await prisma.notification.findFirst({
      where: { recipientId: admin.user.id, entityId: submitted.review.id },
    });
    assert.equal(adminNotification?.link, `/admin/reviews/${submitted.review.id}`);

    const pending = expect(
      await request(app).get('/api/admin/reviews').set('Cookie', admin.cookies),
      200
    );
    assert.equal(pending.reviews.length, 1);
    assert.equal(pending.reviews[0].status, 'pending');

    expect(
      await request(app)
        .post(`/api/admin/reviews/${submitted.review.id}/decision`)
        .set('Cookie', homeowner.cookies)
        .send({ decision: 'published', reason: '' }),
      403
    );

    const published = expect(
      await request(app)
        .post(`/api/admin/reviews/${submitted.review.id}/decision`)
        .set('Cookie', admin.cookies)
        .send({ decision: 'published', reason: '' }),
      200
    );
    assert.equal(published.review.status, 'published');

    const publicReviews = expect(
      await request(app).get(`/api/public/contractors/${contractor.profile.id}/reviews`),
      200
    );
    assert.equal(publicReviews.totalReviews, 1);
    assert.equal(publicReviews.reviews[0].comment, 'Excellent work');

    expect(
      await request(app)
        .post(`/api/admin/reviews/${submitted.review.id}/decision`)
        .set('Cookie', admin.cookies)
        .send({ decision: 'published', reason: '' }),
      409
    );

    const audit = expect(
      await request(app)
        .get('/api/admin/audit-logs?action=review.moderated')
        .set('Cookie', admin.cookies),
      200
    );
    assert.ok(audit.auditLogs.length >= 1);

    const secondBrief = await prisma.brief.create({
      data: { homeownerId: homeowner.user.id, title: 'Second review project', status: 'closed' },
    });
    const secondQuote = await prisma.quote.create({
      data: {
        briefId: secondBrief.id,
        contractorId: contractor.profile.id,
        amount: 100000,
        labourCost: 40000,
        materialCost: 60000,
        scope: 'Second project scope',
        approvalStatus: 'approved',
      },
    });
    const secondProject = await prisma.project.create({
      data: {
        briefId: secondBrief.id,
        quoteId: secondQuote.id,
        contractorId: contractor.profile.id,
        homeownerId: homeowner.user.id,
        status: 'completed',
      },
    });
    const second = expect(
      await request(app)
        .post('/api/homeowner/reviews')
        .set('Cookie', homeowner.cookies)
        .send({ projectId: secondProject.id, rating: 1, comment: 'Not a good fit' }),
      201
    );

    const rejected = expect(
      await request(app)
        .post(`/api/admin/reviews/${second.review.id}/decision`)
        .set('Cookie', admin.cookies)
        .send({ decision: 'rejected', reason: 'Contains personal details' }),
      200
    );
    assert.equal(rejected.review.status, 'rejected');
    assert.equal(rejected.review.moderationReason, 'Contains personal details');

    const afterReject = expect(
      await request(app).get(`/api/public/contractors/${contractor.profile.id}/reviews`),
      200
    );
    assert.equal(afterReject.totalReviews, 1);
  });

  test('a rejected review requires a reason and is visible with that reason to its homeowner', async () => {
    const { homeowner } = await reviewFixture();
    const project = await prisma.project.findFirst({ where: { homeownerId: homeowner.user.id } });
    const submitted = expect(
      await request(app)
        .post('/api/homeowner/reviews')
        .set('Cookie', homeowner.cookies)
        .send({ projectId: project.id, rating: 2, comment: 'Delayed' }),
      201
    );
    const admin = await createAdmin({ email: 'contract-review-admin-2@test.local' });

    expect(
      await request(app)
        .post(`/api/admin/reviews/${submitted.review.id}/decision`)
        .set('Cookie', admin.cookies)
        .send({ decision: 'rejected', reason: '' }),
      400
    );

    expect(
      await request(app)
        .post(`/api/admin/reviews/${submitted.review.id}/decision`)
        .set('Cookie', admin.cookies)
        .send({ decision: 'rejected', reason: 'Unverifiable claim' }),
      200
    );

    const mine = expect(
      await request(app).get('/api/homeowner/reviews').set('Cookie', homeowner.cookies),
      200
    );
    assert.equal(mine.reviews[0].status, 'rejected');
    assert.equal(mine.reviews[0].moderationReason, 'Unverifiable claim');
  });
});
