import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import {
  approve,
  contractorInput,
  createAdmin,
  createHomeowner,
  resetDb,
  tinyPng,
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

async function baseWorkflow(contractorCount = 4) {
  const admin = await createAdmin({ email: 'batch1-admin@test.local' });
  const homeowner = await createHomeowner({ email: 'batch1-owner@test.local' });
  const otherHomeowner = await createHomeowner({ email: 'batch1-other@test.local' });
  const contractors = [];
  for (let index = 1; index <= contractorCount; index += 1) {
    contractors.push(
      await approvedContractor(admin, `batch1-c${index}@test.local`, `Batch 1 Contractor ${index}`)
    );
  }
  const brief = await createSubmittedBrief(homeowner);
  const scope = await createReadyScope(admin, brief.id);
  return { admin, homeowner, otherHomeowner, contractors, brief, scope };
}

describe('batch 1 date validation', () => {
  test('rejects a brief whose expected start is in the past', async () => {
    const homeowner = await createHomeowner({ email: 'date-owner@test.local' });
    const response = await request(app)
      .post('/api/homeowner/briefs')
      .set('Cookie', homeowner.cookies)
      .send(briefInput({ expectedStart: future(-2) }));
    assert.equal(response.status, 400);
    assert.match(response.text, /expectedStart|past/i);
  });

  test('rejects an expired quotation validity date', async () => {
    const { admin, homeowner, contractors, brief, scope } = await baseWorkflow(1);
    const [invitation] = await invite(admin, brief.id, scope.id, [contractors[0].profile.id]);
    const response = await request(app)
      .post(`/api/contractor/invitations/${invitation.id}/quote`)
      .set('Cookie', contractors[0].cookies)
      .send(quoteInput(scope.id, { validUntil: future(-1) }));
    assert.equal(response.status, 400);
    assert.match(response.text, /validUntil|future/i);
    assert.ok(homeowner);
  });
});

describe('batch 1 quotation stages', () => {
  test('rejects duplicate and non-sequential stage numbers', async () => {
    const { admin, contractors, brief, scope } = await baseWorkflow(1);
    const [invitation] = await invite(admin, brief.id, scope.id, [contractors[0].profile.id]);

    const duplicate = quoteInput(scope.id, {
      proposedStages: [
        { name: 'One', sequence: 1, amount: 150000, description: '' },
        { name: 'Two', sequence: 1, amount: 150000, description: '' },
      ],
    });
    const duplicateResponse = await request(app)
      .post(`/api/contractor/invitations/${invitation.id}/quote`)
      .set('Cookie', contractors[0].cookies)
      .send(duplicate);
    assert.equal(duplicateResponse.status, 400);
    assert.match(duplicateResponse.text, /sequential|unique/i);

    const gap = quoteInput(scope.id, {
      proposedStages: [
        { name: 'One', sequence: 1, amount: 150000, description: '' },
        { name: 'Two', sequence: 3, amount: 150000, description: '' },
      ],
    });
    const gapResponse = await request(app)
      .post(`/api/contractor/invitations/${invitation.id}/quote`)
      .set('Cookie', contractors[0].cookies)
      .send(gap);
    assert.equal(gapResponse.status, 400);
    assert.match(gapResponse.text, /sequential|unique/i);
  });

  test('admin can return an approved quotation for rework and the contractor can resubmit', async () => {
    const { admin, contractors, brief, scope } = await baseWorkflow(1);
    const [invitation] = await invite(admin, brief.id, scope.id, [contractors[0].profile.id]);
    const quote = await submitQuote(contractors[0], invitation.id, quoteInput(scope.id));
    await approve('quote', quote.id, admin);

    const reset = expect(
      await request(app)
        .post(`/api/admin/quotes/${quote.id}/reset`)
        .set('Cookie', admin.cookies)
        .send({ reason: 'Stage numbering needs correction' }),
      200
    ).quote;
    assert.equal(reset.approvalStatus, 'rejected');
    assert.match(reset.rejectionReason, /Stage numbering/);

    const stored = await prisma.quote.findUnique({ where: { id: quote.id } });
    assert.equal(stored.approvalStatus, 'rejected');
    assert.equal(stored.approvedSnapshot, null);
    const audit = await prisma.auditLog.findFirst({
      where: { action: 'quote.reset_for_rework', targetId: quote.id },
      orderBy: { createdAt: 'desc' },
    });
    assert.ok(audit);

    const resubmitted = await submitQuote(contractors[0], invitation.id, quoteInput(scope.id));
    assert.equal(resubmitted.approvalStatus, 'pending');
  });
});

describe('batch 1 brief photos', () => {
  test('owner, invited contractor and admin can view a private brief photo; other homeowners cannot', async () => {
    const { admin, homeowner, otherHomeowner, contractors, brief, scope } =
      await baseWorkflow(1);
    await invite(admin, brief.id, scope.id, [contractors[0].profile.id]);

    const upload = expect(
      await request(app)
        .post(`/api/homeowner/briefs/${brief.id}/photos`)
        .set('Cookie', homeowner.cookies)
        .field('caption', '  Kitchen reference  ')
        .attach('photo', tinyPng, 'tiny.png'),
      201
    ).photo;
    assert.equal(upload.caption, 'Kitchen reference');
    assert.match(upload.viewUrl, new RegExp(`/api/briefs/${brief.id}/photos/${upload.id}/file$`));
    assert.equal(upload.url, undefined);
    assert.equal(upload.storagePath, undefined);

    const asOwner = await request(app)
      .get(upload.viewUrl)
      .set('Cookie', homeowner.cookies);
    assert.equal(asOwner.status, 200);
    assert.match(asOwner.headers['content-type'], /image\/webp/);

    const asContractor = await request(app)
      .get(upload.viewUrl)
      .set('Cookie', contractors[0].cookies);
    assert.equal(asContractor.status, 200);

    const asAdmin = await request(app).get(upload.viewUrl).set('Cookie', admin.cookies);
    assert.equal(asAdmin.status, 200);

    const asOther = await request(app)
      .get(upload.viewUrl)
      .set('Cookie', otherHomeowner.cookies);
    assert.equal(asOther.status, 404);
  });

  test('rejects overlong captions and caps the number of photos per brief', async () => {
    const { homeowner, brief } = await baseWorkflow(0);

    const tooLong = await request(app)
      .post(`/api/homeowner/briefs/${brief.id}/photos`)
      .set('Cookie', homeowner.cookies)
      .field('caption', 'x'.repeat(301))
      .attach('photo', tinyPng, 'tiny.png');
    assert.equal(tooLong.status, 400);

    for (let index = 0; index < 12; index += 1) {
      expect(
        await request(app)
          .post(`/api/homeowner/briefs/${brief.id}/photos`)
          .set('Cookie', homeowner.cookies)
          .attach('photo', tinyPng, `tiny-${index}.png`),
        201
      );
    }
    const overflow = await request(app)
      .post(`/api/homeowner/briefs/${brief.id}/photos`)
      .set('Cookie', homeowner.cookies)
      .attach('photo', tinyPng, 'overflow.png');
    assert.equal(overflow.status, 409);
    assert.match(overflow.body.error, /12|maximum/i);
  });
});

describe('batch 1 invitations', () => {
  test('counts only active invitations against the three-contractor limit', async () => {
    const { admin, contractors, brief, scope } = await baseWorkflow(5);
    const invitations = await invite(admin, brief.id, scope.id, [
      contractors[0].profile.id,
      contractors[1].profile.id,
      contractors[2].profile.id,
    ]);

    const fourth = await request(app)
      .post(`/api/admin/briefs/${brief.id}/invitations`)
      .set('Cookie', admin.cookies)
      .send({ scopeVersionId: scope.id, contractorIds: [contractors[3].profile.id] });
    assert.equal(fourth.status, 409);

    const declined = expect(
      await request(app)
        .post(`/api/contractor/invitations/${invitations[0].id}/decline`)
        .set('Cookie', contractors[0].cookies)
        .send({}),
      200
    ).invitation;
    assert.equal(declined.status, 'declined');

    await invite(admin, brief.id, scope.id, [contractors[3].profile.id]);

    const fifth = await request(app)
      .post(`/api/admin/briefs/${brief.id}/invitations`)
      .set('Cookie', admin.cookies)
      .send({ scopeVersionId: scope.id, contractorIds: [contractors[4].profile.id] });
    assert.equal(fifth.status, 409);
  });

  test('admin can replace a declined invitation with another eligible contractor', async () => {
    const { admin, contractors, brief, scope } = await baseWorkflow(4);
    const invitations = await invite(admin, brief.id, scope.id, [
      contractors[0].profile.id,
      contractors[1].profile.id,
      contractors[2].profile.id,
    ]);
    await request(app)
      .post(`/api/contractor/invitations/${invitations[0].id}/decline`)
      .set('Cookie', contractors[0].cookies)
      .send({});

    const replacement = expect(
      await request(app)
        .post(`/api/admin/invitations/${invitations[0].id}/replace`)
        .set('Cookie', admin.cookies)
        .send({ contractorId: contractors[3].profile.id }),
      201
    ).invitation;
    assert.equal(replacement.contractorId, contractors[3].profile.id);
    assert.equal(replacement.status, 'invited');

    const active = await prisma.briefInvitation.count({
      where: { briefId: brief.id, status: { in: ['invited', 'quoted'] } },
    });
    assert.equal(active, 3);
  });
});

describe('batch 1 account data', () => {
  test('registration persists the phone number and exposes it only on the account', async () => {
    const response = await request(app).post('/api/auth/register').send({
      name: 'Phone Owner',
      email: 'phone-owner@test.local',
      password,
      phone: '+91 90000 00009',
    });
    expect(response, 201);

    const stored = await prisma.user.findUnique({ where: { email: 'phone-owner@test.local' } });
    assert.equal(stored.phone, '9000000009');

    const me = expect(
      await request(app).get('/api/auth/me').set('Cookie', response.headers['set-cookie']),
      200
    );
    assert.equal(me.phone, '9000000009');
    assert.equal(me.mustChangePassword, false);

    const publicContractors = expect(
      await request(app).get('/api/public/contractors'),
      200
    );
    assert.equal(JSON.stringify(publicContractors).includes('9000000009'), false);
  });

  test('applies platform notification defaults to newly registered accounts', async () => {
    const admin = await createAdmin({ email: 'defaults-admin@test.local' });
    const desired = { inApp: true, milestones: false, issues: true, payments: false };
    expect(
      await request(app)
        .put('/api/admin/settings')
        .set('Cookie', admin.cookies)
        .send({ settings: [{ key: 'notificationDefaults', value: desired }] }),
      200
    );

    const response = await request(app).post('/api/auth/register').send({
      name: 'Defaults Owner',
      email: 'defaults-owner@test.local',
      password,
      phone: '9000000008',
    });
    expect(response, 201);

    const preferences = expect(
      await request(app)
        .get('/api/homeowner/notifications/preferences')
        .set('Cookie', response.headers['set-cookie']),
      200
    ).preferences;
    assert.deepEqual(preferences, desired);
  });
});
