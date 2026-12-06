import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import {
  approve,
  contractorInput,
  createAdmin,
  createHomeowner,
  resetDb,
} from './helpers.js';

beforeEach(async () => {
  await resetDb();
});

const password = 'TestPassword123!';
const future = (days) => new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

function expect(response, status) {
  assert.equal(response.status, status, `${response.body?.error || ''} ${response.text || ''}`);
  return response.body;
}

async function approvedContractor(admin, email, businessName) {
  const created = expect(
    await request(app)
      .post('/api/admin/contractors')
      .set('Cookie', admin.cookies)
      .send(contractorInput({ businessName })),
    201
  ).contractor;
  await approve('contractor', created.id, admin);

  const user = expect(
    await request(app)
      .post('/api/admin/contractor-users')
      .set('Cookie', admin.cookies)
      .send({ contractorId: created.id, email, password, name: businessName }),
    201
  ).user;

  const login = await request(app).post('/api/auth/login').send({ email, password });
  expect(login, 200);
  return { profile: created, user, cookies: login.headers['set-cookie'] };
}

function briefInput(overrides = {}) {
  return {
    homeownerName: 'Audit Homeowner',
    phone: '9000000001',
    title: 'Kitchen and wardrobe interiors',
    description: 'Detailed homeowner requirements',
    location: 'Indiranagar, Bengaluru',
    areaSqft: 1200,
    propertyType: 'apartment',
    flatSize: '3BHK',
    bedrooms: 3,
    projectType: 'modular_kitchen',
    requiredWork: ['modular kitchen', 'wardrobes'],
    budgetMin: 200000,
    budgetMax: 500000,
    preferredPackage: 'standard',
    expectedStart: future(10),
    additionalRequirements: 'No appliances included',
    saveAsDraft: false,
    ...overrides,
  };
}

function scopeInput(overrides = {}) {
  return {
    status: 'ready',
    contactMethod: 'call',
    contactAt: future(-1),
    measurements: [{ room: 'Kitchen', measurement: '10 x 8 ft', notes: 'One window' }],
    roomRequirements: [{ room: 'Kitchen', requirement: 'Loft and tall unit' }],
    includedWork: ['Kitchen cabinets', 'Wardrobe shutters'],
    excludedWork: ['Appliances', 'Loose furniture'],
    materialExpectations: ['BWR plywood', 'Matte laminate'],
    notes: 'Scope checked by call',
    ...overrides,
  };
}

function quoteInput(scopeVersionId, overrides = {}) {
  return {
    scopeVersionId,
    packageId: null,
    packageLevel: 'standard',
    scope: 'Kitchen and wardrobe work as per approved scope',
    lineItems: [
      { description: 'Kitchen cabinetry', quantity: 1, unit: 'set', amount: 180000 },
      { description: 'Wardrobes', quantity: 1, unit: 'set', amount: 120000 },
    ],
    materialBrand: 'Documented brand',
    materialSpecification: 'Documented specification',
    plywoodGrade: 'BWR',
    laminateSpecification: 'Matte',
    hardwareSpecification: 'Documented hardware',
    warranty: 'Written warranty terms',
    labourCost: 80000,
    materialCost: 220000,
    totalAmount: 300000,
    estimatedDuration: '8 weeks',
    proposedStages: [
      { name: 'Material procurement', sequence: 1, amount: 150000, description: '' },
      { name: 'Installation', sequence: 2, amount: 150000, description: '' },
    ],
    exclusions: ['Appliances'],
    notes: '',
    validUntil: future(14),
    saveAsDraft: false,
    ...overrides,
  };
}

async function createSubmittedBrief(homeowner, overrides = {}) {
  return expect(
    await request(app)
      .post('/api/homeowner/briefs')
      .set('Cookie', homeowner.cookies)
      .send(briefInput(overrides)),
    201
  ).brief;
}

async function createReadyScope(admin, briefId, overrides = {}) {
  return expect(
    await request(app)
      .post(`/api/admin/briefs/${briefId}/scopes`)
      .set('Cookie', admin.cookies)
      .send(scopeInput(overrides)),
    201
  ).scope;
}

async function invite(admin, briefId, scopeVersionId, contractorIds) {
  return expect(
    await request(app)
      .post(`/api/admin/briefs/${briefId}/invitations`)
      .set('Cookie', admin.cookies)
      .send({ scopeVersionId, contractorIds }),
    201
  ).invitations;
}

async function submitQuote(contractor, invitationId, input) {
  return expect(
    await request(app)
      .post(`/api/contractor/invitations/${invitationId}/quote`)
      .set('Cookie', contractor.cookies)
      .send(input),
    201
  ).quote;
}

async function setupQuoteWorkflow() {
  const admin = await createAdmin({ email: 'batch2-admin@test.local' });
  const homeowner = await createHomeowner({ email: 'batch2-owner@test.local' });
  const contractors = [
    await approvedContractor(admin, 'batch2-c1@test.local', 'Batch 2 Contractor 1'),
    await approvedContractor(admin, 'batch2-c2@test.local', 'Batch 2 Contractor 2'),
  ];
  const brief = await createSubmittedBrief(homeowner);
  const scope = await createReadyScope(admin, brief.id);
  const invitations = await invite(admin, brief.id, scope.id, [
    contractors[0].profile.id,
    contractors[1].profile.id,
  ]);
  return { admin, homeowner, contractors, brief, scope, invitations };
}

describe('batch 2 password reset', () => {
  test('admin issues a one-time temporary password, forces a change, revokes sessions and never audits the secret', async () => {
    const admin = await createAdmin({ email: 'reset-admin@test.local' });
    const homeowner = await createHomeowner({ email: 'reset-owner@test.local' });

    const forbidden = await request(app)
      .post(`/api/admin/users/${homeowner.user.id}/reset-password`)
      .set('Cookie', homeowner.cookies)
      .send({ reason: 'Not allowed' });
    assert.equal(forbidden.status, 403);

    const reset = expect(
      await request(app)
        .post(`/api/admin/users/${homeowner.user.id}/reset-password`)
        .set('Cookie', admin.cookies)
        .send({ reason: 'Account recovery' }),
      200
    );
    assert.equal(reset.mustChangePassword, true);
    assert.equal(reset.user.mustChangePassword, true);
    assert.equal(typeof reset.temporaryPassword, 'string');
    assert.ok(reset.temporaryPassword.length >= 12);

    const stored = await prisma.user.findUnique({ where: { id: homeowner.user.id } });
    assert.equal(stored.mustChangePassword, true);
    assert.notEqual(stored.passwordHash, reset.temporaryPassword);
    assert.equal(await bcrypt.compare(reset.temporaryPassword, stored.passwordHash), true);

    const oldSession = await request(app)
      .get('/api/auth/me')
      .set('Cookie', homeowner.cookies);
    assert.equal(oldSession.status, 401);

    const auditRows = await prisma.auditLog.findMany({
      where: { action: 'user.password_reset', targetId: homeowner.user.id },
    });
    assert.equal(auditRows.length, 1);
    assert.equal(JSON.stringify(auditRows).includes(reset.temporaryPassword), false);
    assert.equal(auditRows[0].actorId, admin.user.id);

    const detail = expect(
      await request(app)
        .get(`/api/admin/users/${homeowner.user.id}`)
        .set('Cookie', admin.cookies),
      200
    );
    assert.equal(JSON.stringify(detail).includes(reset.temporaryPassword), false);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: homeowner.user.email, password: reset.temporaryPassword });
    expect(login, 200);
    assert.equal(login.body.mustChangePassword, true);
    const cookies = login.headers['set-cookie'];

    const me = expect(await request(app).get('/api/auth/me').set('Cookie', cookies), 200);
    assert.equal(me.mustChangePassword, true);

    const blocked = await request(app).get('/api/homeowner/dashboard').set('Cookie', cookies);
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, 'PASSWORD_CHANGE_REQUIRED');

    const changed = expect(
      await request(app)
        .post('/api/auth/change-password')
        .set('Cookie', cookies)
        .send({ currentPassword: reset.temporaryPassword, newPassword: 'ReplacementPass123!' }),
      200
    );
    assert.equal(changed.mustChangePassword, false);

    const meAfter = expect(await request(app).get('/api/auth/me').set('Cookie', cookies), 200);
    assert.equal(meAfter.mustChangePassword, false);

    const relogin = await request(app)
      .post('/api/auth/login')
      .send({ email: homeowner.user.email, password: 'ReplacementPass123!' });
    expect(relogin, 200);

    const tempLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: homeowner.user.email, password: reset.temporaryPassword });
    assert.equal(tempLogin.status, 401);
  });
});

describe('batch 2 pagination', () => {
  test('paginates admin users, audit logs and reports with a bounded page size', async () => {
    const admin = await createAdmin({ email: 'page-admin@test.local' });
    for (let index = 0; index < 5; index += 1) {
      await prisma.user.create({
        data: {
          email: `page-owner-${index}@test.local`,
          passwordHash: 'not-used',
          role: 'homeowner',
          status: 'active',
          name: `Page Owner ${index}`,
        },
      });
    }

    const first = expect(
      await request(app)
        .get('/api/admin/users?page=1&limit=2')
        .set('Cookie', admin.cookies),
      200
    );
    assert.equal(first.users.length, 2);
    assert.deepEqual(first.pagination, { page: 1, limit: 2, total: 6, totalPages: 3 });

    const third = expect(
      await request(app)
        .get('/api/admin/users?page=3&limit=2')
        .set('Cookie', admin.cookies),
      200
    );
    assert.equal(third.users.length, 2);
    assert.equal(third.pagination.page, 3);
    const ids = new Set([...first.users, ...third.users].map((item) => item.id));
    assert.equal(ids.size, 4);

    const tooLarge = await request(app)
      .get('/api/admin/users?limit=101')
      .set('Cookie', admin.cookies);
    assert.equal(tooLarge.status, 400);

    for (let index = 0; index < 5; index += 1) {
      await prisma.auditLog.create({
        data: {
          actorId: admin.user.id,
          action: `batch2.action${index}`,
          targetType: 'test',
          targetId: `target-${index}`,
        },
      });
    }
    const auditPage = expect(
      await request(app)
        .get('/api/admin/audit-logs?page=2&limit=2')
        .set('Cookie', admin.cookies),
      200
    );
    assert.equal(auditPage.items.length, 2);
    assert.equal(auditPage.auditLogs.length, 2);
    assert.equal(auditPage.pagination.total, 5);
    assert.equal(auditPage.pagination.page, 2);

    const userReport = expect(
      await request(app)
        .get('/api/admin/reports?report=users&page=2&limit=2')
        .set('Cookie', admin.cookies),
      200
    );
    assert.equal(userReport.users.length, 2);
    assert.deepEqual(userReport.pagination, {
      page: 2,
      limit: 2,
      total: 6,
      totalPages: 3,
    });

    const onboarding = expect(
      await request(app)
        .get('/api/admin/reports?report=onboarding&page=1&limit=2')
        .set('Cookie', admin.cookies),
      200
    );
    assert.equal(onboarding.recentUsers.length, 2);
    assert.equal(onboarding.pagination.limit, 2);

    const reportTooLarge = await request(app)
      .get('/api/admin/reports?report=users&limit=101')
      .set('Cookie', admin.cookies);
    assert.equal(reportTooLarge.status, 400);
  });

  test('paginates notifications for the signed-in recipient', async () => {
    const homeowner = await createHomeowner({ email: 'page-owner@test.local' });
    for (let index = 0; index < 5; index += 1) {
      await prisma.notification.create({
        data: {
          recipientId: homeowner.user.id,
          type: 'batch2_test',
          title: `Notification ${index}`,
          body: 'Pagination fixture',
          entityType: 'user',
          entityId: homeowner.user.id,
        },
      });
    }

    const page = expect(
      await request(app)
        .get('/api/homeowner/notifications?page=2&limit=2')
        .set('Cookie', homeowner.cookies),
      200
    );
    assert.equal(page.items.length, 2);
    assert.equal(page.unreadCount, 5);
    assert.deepEqual(page.pagination, {
      page: 2,
      limit: 2,
      total: 5,
      totalPages: 3,
    });

    const tooLarge = await request(app)
      .get('/api/homeowner/notifications?limit=101')
      .set('Cookie', homeowner.cookies);
    assert.equal(tooLarge.status, 400);
  });
});

describe('batch 2 agreement contact privacy', () => {
  test('counterparty phone and email appear only after both parties accept', async () => {
    const { homeowner, contractors, scope, invitations } = await setupQuoteWorkflow();
    const quote = await submitQuote(contractors[0], invitations[0].id, quoteInput(scope.id));
    const admin = await createAdmin({ email: 'contacts-admin@test.local' });
    await approve('quote', quote.id, admin);

    const selected = expect(
      await request(app)
        .post(`/api/homeowner/quotes/${quote.id}/select`)
        .set('Cookie', homeowner.cookies)
        .send({ reason: 'Chosen quotation' }),
      200
    ).agreement;
    const agreementId = selected.id;

    const ownerBefore = expect(
      await request(app)
        .get(`/api/homeowner/agreements/${agreementId}`)
        .set('Cookie', homeowner.cookies),
      200
    ).agreement;
    assert.equal(ownerBefore.contractorDetails.email, undefined);
    assert.equal(ownerBefore.contractorDetails.phone, undefined);

    const contractorBefore = expect(
      await request(app)
        .get(`/api/contractor/agreements/${agreementId}`)
        .set('Cookie', contractors[0].cookies),
      200
    ).agreement;
    assert.equal(contractorBefore.homeownerDetails.email, undefined);
    assert.equal(contractorBefore.homeownerDetails.phone, undefined);

    expect(
      await request(app)
        .post(`/api/homeowner/agreements/${agreementId}/accept`)
        .set('Cookie', homeowner.cookies)
        .send({}),
      200
    );

    const ownerAwaiting = expect(
      await request(app)
        .get(`/api/homeowner/agreements/${agreementId}`)
        .set('Cookie', homeowner.cookies),
      200
    ).agreement;
    assert.equal(ownerAwaiting.contractorDetails.email, undefined);
    assert.equal(ownerAwaiting.contractorDetails.phone, undefined);

    const accepted = expect(
      await request(app)
        .post(`/api/contractor/agreements/${agreementId}/accept`)
        .set('Cookie', contractors[0].cookies)
        .send({}),
      200
    ).agreement;
    assert.equal(accepted.status, 'accepted');

    const ownerAfter = expect(
      await request(app)
        .get(`/api/homeowner/agreements/${agreementId}`)
        .set('Cookie', homeowner.cookies),
      200
    ).agreement;
    assert.equal(ownerAfter.contractorDetails.email, contractors[0].user.email);
    assert.equal(ownerAfter.contractorDetails.phone, contractors[0].profile.phone);

    const contractorAfter = expect(
      await request(app)
        .get(`/api/contractor/agreements/${agreementId}`)
        .set('Cookie', contractors[0].cookies),
      200
    ).agreement;
    assert.equal(contractorAfter.homeownerDetails.email, homeowner.user.email);
    assert.equal(contractorAfter.homeownerDetails.phone, '9000000001');
  });
});

describe('batch 2 brief close guard', () => {
  test('closing a brief with an active quotation requires explicit confirmation', async () => {
    const { homeowner, contractors, brief, invitations } = await setupQuoteWorkflow();

    const emptyBrief = await createSubmittedBrief(homeowner, {
      title: 'Brief without quotations',
    });
    const closedDirectly = expect(
      await request(app)
        .post(`/api/homeowner/briefs/${emptyBrief.id}/close`)
        .set('Cookie', homeowner.cookies)
        .send({}),
      200
    ).brief;
    assert.equal(closedDirectly.status, 'closed');

    await submitQuote(contractors[0], invitations[0].id, quoteInput(invitations[0].scopeVersionId));

    const blocked = await request(app)
      .post(`/api/homeowner/briefs/${brief.id}/close`)
      .set('Cookie', homeowner.cookies)
      .send({});
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.requiresConfirmation, true);
    assert.match(blocked.body.error, /quotation/i);

    const confirmed = expect(
      await request(app)
        .post(`/api/homeowner/briefs/${brief.id}/close`)
        .set('Cookie', homeowner.cookies)
        .send({ confirm: true }),
      200
    ).brief;
    assert.equal(confirmed.status, 'closed');
  });

  test('closing a brief with a project requires explicit confirmation', async () => {
    const { admin, homeowner, contractors, brief, scope, invitations } =
      await setupQuoteWorkflow();
    const quote = await submitQuote(
      contractors[0],
      invitations[0].id,
      quoteInput(scope.id)
    );
    await approve('quote', quote.id, admin);
    await prisma.project.create({
      data: {
        briefId: brief.id,
        quoteId: quote.id,
        contractorId: contractors[0].profile.id,
        homeownerId: homeowner.user.id,
        status: 'planning',
      },
    });

    const blocked = await request(app)
      .post(`/api/homeowner/briefs/${brief.id}/close`)
      .set('Cookie', homeowner.cookies)
      .send({});
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.requiresConfirmation, true);
    assert.match(blocked.body.error, /project/i);
  });
});
