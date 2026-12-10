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
    homeownerName: 'Test Homeowner',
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
  const body = expect(
    await request(app)
      .post('/api/homeowner/briefs')
      .set('Cookie', homeowner.cookies)
      .send(briefInput(overrides)),
    201
  );
  return body.brief;
}

async function createReadyScope(admin, briefId, overrides = {}) {
  const body = expect(
    await request(app)
      .post(`/api/admin/briefs/${briefId}/scopes`)
      .set('Cookie', admin.cookies)
      .send(scopeInput(overrides)),
    201
  );
  return body.scope;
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
  const body = expect(
    await request(app)
      .post(`/api/contractor/invitations/${invitationId}/quote`)
      .set('Cookie', contractor.cookies)
      .send(input),
    201
  );
  return body.quote;
}

async function setupWorkflow({ quoteCount = 2 } = {}) {
  const admin = await createAdmin({ email: 'phase4-admin@test.local' });
  const homeowner = await createHomeowner({ email: 'phase4-owner@test.local' });
  const otherHomeowner = await createHomeowner({ email: 'phase4-other@test.local' });
  const contractors = [];
  for (let index = 1; index <= quoteCount + 1; index += 1) {
    contractors.push(
      await approvedContractor(admin, `phase4-c${index}@test.local`, `Phase 4 Contractor ${index}`)
    );
  }

  const brief = await createSubmittedBrief(homeowner);
  const scope = await createReadyScope(admin, brief.id);
  const invitations = await invite(
    admin,
    brief.id,
    scope.id,
    contractors.slice(0, quoteCount).map((item) => item.profile.id)
  );

  return { admin, homeowner, otherHomeowner, contractors, brief, scope, invitations };
}

describe('homeowner project briefs', () => {
  test('creates a validated brief and isolates homeowner data', async () => {
    const admin = await createAdmin({ email: 'brief-admin@test.local' });
    const homeowner = await createHomeowner({ email: 'brief-owner@test.local' });
    const other = await createHomeowner({ email: 'brief-other@test.local' });

    const created = expect(
      await request(app)
        .post('/api/homeowner/briefs')
        .set('Cookie', homeowner.cookies)
        .send(briefInput()),
      201
    ).brief;
    assert.equal(created.status, 'open');
    assert.equal(created.phone, '9000000001');
    assert.equal(created.requiredWork.length, 2);

    expect(
      await request(app)
        .get(`/api/homeowner/briefs/${created.id}`)
        .set('Cookie', other.cookies),
      404
    );
    expect(
      await request(app)
        .post(`/api/admin/briefs/${created.id}/scopes`)
        .set('Cookie', other.cookies)
        .send(scopeInput()),
      403
    );

    expect(
      await request(app)
        .post('/api/homeowner/briefs')
        .set('Cookie', homeowner.cookies)
        .send(briefInput({ budgetMin: 500000, budgetMax: 100000 })),
      400
    );
    expect(
      await request(app)
        .post('/api/homeowner/briefs')
        .set('Cookie', homeowner.cookies)
        .send(briefInput({ projectType: 'not_a_real_project_type' })),
      400
    );

    const audit = await prisma.auditLog.findMany({
      where: { targetType: 'brief', targetId: created.id, action: 'brief.submit' },
    });
    assert.equal(audit.length, 1);
    assert.equal(audit[0].actorId, homeowner.user.id);
    assert.ok(admin);
  });

  test('saves a draft and submits it only when requested', async () => {
    const homeowner = await createHomeowner({ email: 'draft-owner@test.local' });
    const draft = expect(
      await request(app)
        .post('/api/homeowner/briefs')
        .set('Cookie', homeowner.cookies)
        .send(briefInput({ saveAsDraft: true })),
      201
    ).brief;
    assert.equal(draft.status, 'draft');

    const submitted = expect(
      await request(app)
        .post(`/api/homeowner/briefs/${draft.id}/submit`)
        .set('Cookie', homeowner.cookies)
        .send({}),
      200
    ).brief;
    assert.equal(submitted.status, 'open');
    assert.ok(submitted.submittedAt);
  });
});

describe('admin scope check and contractor assignment', () => {
  test('versions scope records and binds invitations to a ready scope', async () => {
    const admin = await createAdmin({ email: 'scope-admin@test.local' });
    const homeowner = await createHomeowner({ email: 'scope-owner@test.local' });
    const brief = await createSubmittedBrief(homeowner);
    const first = await createReadyScope(admin, brief.id);
    const second = await createReadyScope(admin, brief.id, {
      status: 'under_review',
      notes: 'Second scope version under review',
    });

    const scopes = expect(
      await request(app)
        .get(`/api/admin/briefs/${brief.id}/scopes`)
        .set('Cookie', admin.cookies),
      200
    ).scopes;
    assert.deepEqual(
      scopes.map((scope) => scope.version).sort((a, b) => a - b),
      [1, 2]
    );
    assert.equal(first.status, 'ready');
    assert.equal(second.status, 'under_review');

    expect(
      await request(app)
        .post(`/api/admin/briefs/${brief.id}/invitations`)
        .set('Cookie', admin.cookies)
        .send({ scopeVersionId: second.id, contractorIds: [] }),
      400
    );

    const contractor = await approvedContractor(admin, 'scope-c1@test.local', 'Scope Contractor');
    const invitations = await invite(admin, brief.id, first.id, [contractor.profile.id]);
    assert.equal(invitations.length, 1);
    assert.equal(invitations[0].scopeVersionId, first.id);

    const auditActions = (
      await prisma.auditLog.findMany({ where: { targetType: 'brief_scope' } })
    ).map((entry) => entry.action);
    assert.ok(auditActions.includes('scope.create'));
  });

  test('only eligible invited contractors can access a brief', async () => {
    const { admin, brief, scope, contractors, invitations } = await setupWorkflow({ quoteCount: 1 });
    const uninvited = contractors[1];

    expect(
      await request(app)
        .get(`/api/contractor/invitations/${invitations[0].id}`)
        .set('Cookie', uninvited.cookies),
      404
    );
    expect(
      await request(app)
        .post(`/api/contractor/invitations/${invitations[0].id}/quote`)
        .set('Cookie', uninvited.cookies)
        .send(quoteInput(scope.id)),
      404
    );

    const ineligible = expect(
      await request(app)
        .post('/api/admin/contractors')
        .set('Cookie', admin.cookies)
        .send(contractorInput({ businessName: 'Ineligible Contractor', verificationLevel: 0 })),
      201
    ).contractor;
    expect(
      await request(app)
        .post(`/api/admin/briefs/${brief.id}/invitations`)
        .set('Cookie', admin.cookies)
        .send({ scopeVersionId: scope.id, contractorIds: [ineligible.id] }),
      409
    );
  });
});

describe('contractor quotations', () => {
  test('drafts are editable, submitted versions are preserved and rivals stay private', async () => {
    const { admin, brief, scope, invitations, contractors, homeowner } = await setupWorkflow();
    const first = contractors[0];
    const second = contractors[1];

    const draft = await submitQuote(first, invitations[0].id, {
      ...quoteInput(scope.id),
      saveAsDraft: true,
    });
    assert.equal(draft.approvalStatus, 'draft');

    const submitted = expect(
      await request(app)
        .put(`/api/contractor/quotes/${draft.id}`)
        .set('Cookie', first.cookies)
        .send(quoteInput(scope.id, { totalAmount: 320000, labourCost: 90000, materialCost: 230000,
          proposedStages: [
            { name: 'Material procurement', sequence: 1, amount: 160000, description: '' },
            { name: 'Installation', sequence: 2, amount: 160000, description: '' },
          ] })),
      200
    ).quote;
    assert.equal(submitted.approvalStatus, 'pending');

    const quoteHistory = expect(
      await request(app)
        .get(`/api/contractor/quotes/${draft.id}/history`)
        .set('Cookie', first.cookies),
      200
    );
    const versions = quoteHistory.versions;
    assert.equal(versions.length, 2);
    assert.equal(Number(versions.find((item) => item.version === 1).snapshot.amount), 300000);
    assert.equal(Number(versions.find((item) => item.version === 2).snapshot.amount), 320000);
    // Contractor activity feeds identify the actor by display name and role only.
    assert.ok(quoteHistory.history.length > 0);
    assert.equal(JSON.stringify(quoteHistory.history).includes('@test.local'), false);
    for (const entry of quoteHistory.history) {
      assert.equal(Object.hasOwn(entry, 'actorEmail'), false);
      assert.equal(typeof entry.actorName, 'string');
      assert.equal(typeof entry.actorRole, 'string');
    }

    expect(
      await request(app)
        .put(`/api/contractor/quotes/${draft.id}`)
        .set('Cookie', first.cookies)
        .send(quoteInput(scope.id)),
      409
    );

    const rivalQuote = await submitQuote(second, invitations[1].id, quoteInput(scope.id));
    const ownQuotes = expect(
      await request(app).get('/api/contractor/quotes').set('Cookie', first.cookies),
      200
    ).quotes;
    assert.deepEqual(ownQuotes.map((quote) => quote.id), [draft.id]);
    expect(
      await request(app)
        .get(`/api/contractor/quotes/${rivalQuote.id}`)
        .set('Cookie', first.cookies),
      404
    );

    expect(
      await request(app)
        .post(`/api/contractor/invitations/${invitations[0].id}/quote`)
        .set('Cookie', first.cookies)
        .send(quoteInput(scope.id, { totalAmount: 100000 })),
      400
    );

    await approve('quote', draft.id, admin);
    await approve('quote', rivalQuote.id, admin);

    const comparison = expect(
      await request(app)
        .get(`/api/homeowner/briefs/${brief.id}/quotes`)
        .set('Cookie', homeowner.cookies),
      200
    ).quotes;
    assert.equal(comparison.length, 2);
    for (const quote of comparison) {
      assert.ok(quote.contractor.businessName);
      assert.ok(!('phone' in quote.contractor));
      assert.ok(!('upiId' in quote.contractor));
      assert.equal(quote.plywoodGrade, 'BWR');
      assert.ok(quote.proposedStages.length >= 1);
    }
  });

  test('quotations only use approved packages with an approved snapshot', async () => {
    const { scope, invitations, contractors } = await setupWorkflow({ quoteCount: 1 });
    const contractor = contractors[0];
    const packageFields = {
      contractorId: contractor.profile.id,
      name: 'Kitchen package',
      category: 'Modular kitchen',
      level: 'standard',
      materials: ['BWR plywood'],
      exclusions: ['Appliances'],
      amount: 300000,
    };

    const pendingPackage = await prisma.package.create({
      data: { ...packageFields, approvalStatus: 'pending' },
    });
    expect(
      await request(app)
        .post(`/api/contractor/invitations/${invitations[0].id}/quote`)
        .set('Cookie', contractor.cookies)
        .send(quoteInput(scope.id, { packageId: pendingPackage.id })),
      409
    );

    const approvedWithoutSnapshot = await prisma.package.create({
      data: { ...packageFields, approvalStatus: 'approved', approvedSnapshot: null },
    });
    expect(
      await request(app)
        .post(`/api/contractor/invitations/${invitations[0].id}/quote`)
        .set('Cookie', contractor.cookies)
        .send(quoteInput(scope.id, { packageId: approvedWithoutSnapshot.id })),
      409
    );

    const approvedPackage = await prisma.package.create({
      data: {
        ...packageFields,
        approvalStatus: 'approved',
        approvedSnapshot: { ...packageFields, name: 'Approved kitchen package' },
      },
    });
    const quote = await submitQuote(
      contractor,
      invitations[0].id,
      quoteInput(scope.id, { packageId: approvedPackage.id })
    );
    assert.equal(quote.packageId, approvedPackage.id);
  });

  test('homeowners can request clarification and decline a quotation', async () => {
    const { invitations, contractors, scope, homeowner } = await setupWorkflow();
    const quote = await submitQuote(contractors[1], invitations[1].id, quoteInput(scope.id));

    expect(
      await request(app)
        .post(`/api/homeowner/quotes/${quote.id}/clarifications`)
        .set('Cookie', homeowner.cookies)
        .send({ message: 'Please confirm the plywood grade.' }),
      409
    );

    expect(
      await request(app)
        .post(`/api/admin/approvals/quote/${quote.id}`)
        .set('Cookie', homeowner.cookies)
        .send({ decision: 'approve', reason: '' }),
      403
    );

    const admin = await createAdmin({ email: 'clarify-admin@test.local' });
    await approve('quote', quote.id, admin);

    const clarification = expect(
      await request(app)
        .post(`/api/homeowner/quotes/${quote.id}/clarifications`)
        .set('Cookie', homeowner.cookies)
        .send({ message: 'Please confirm the plywood grade.' }),
      201
    ).clarification;
    assert.equal(clarification.status, 'open');

    const answered = expect(
      await request(app)
        .post(`/api/contractor/clarifications/${clarification.id}/respond`)
        .set('Cookie', contractors[1].cookies)
        .send({ response: 'Confirmed BWR grade.' }),
      200
    ).clarification;
    assert.equal(answered.status, 'answered');

    const declined = expect(
      await request(app)
        .post(`/api/homeowner/quotes/${quote.id}/reject`)
        .set('Cookie', homeowner.cookies)
        .send({ reason: 'Budget mismatch' }),
      200
    ).quote;
    assert.equal(declined.homeownerDecision, 'rejected');
  });
});

describe('quote selection and agreements', () => {
  test('only one quote can be selected and accepted agreements are immutable versions', async () => {
    const { admin, brief, scope, invitations, contractors, homeowner } = await setupWorkflow();
    const firstQuote = await submitQuote(contractors[0], invitations[0].id, quoteInput(scope.id));
    const secondQuote = await submitQuote(contractors[1], invitations[1].id, quoteInput(scope.id));
    await approve('quote', firstQuote.id, admin);
    await approve('quote', secondQuote.id, admin);

    const selected = expect(
      await request(app)
        .post(`/api/homeowner/quotes/${firstQuote.id}/select`)
        .set('Cookie', homeowner.cookies)
        .send({ reason: 'Best documented scope fit' }),
      200
    );
    assert.equal(selected.agreement.status, 'awaiting_homeowner');
    assert.equal(selected.agreement.version, 1);

    expect(
      await request(app)
        .post(`/api/homeowner/quotes/${secondQuote.id}/select`)
        .set('Cookie', homeowner.cookies)
        .send({}),
      409
    );

    const awaitingContractor = expect(
      await request(app)
        .post(`/api/homeowner/agreements/${selected.agreement.id}/accept`)
        .set('Cookie', homeowner.cookies)
        .send({}),
      200
    ).agreement;
    assert.equal(awaitingContractor.status, 'awaiting_contractor');

    const accepted = expect(
      await request(app)
        .post(`/api/contractor/agreements/${selected.agreement.id}/accept`)
        .set('Cookie', contractors[0].cookies)
        .send({}),
      200
    ).agreement;
    assert.equal(accepted.status, 'accepted');
    assert.equal(accepted.homeownerFeeRate, 0);
    assert.equal(accepted.contractorFeeRate, 0.1);
    assert.ok(accepted.acceptedAt);
    assert.ok(accepted.paymentTerms.includes('pays Continuous Craft'));
    assert.ok(accepted.paymentTerms.includes('releases the milestone amount'));
    assert.ok(accepted.paymentTerms.includes('cancelled midway'));
    assert.ok(accepted.feeTerms.includes('proposed'));

    const project = await prisma.project.findUnique({ where: { quoteId: firstQuote.id } });
    assert.ok(project);
    assert.equal(project.briefId, brief.id);
    const milestones = await prisma.milestone.findMany({ where: { projectId: project.id } });
    assert.equal(milestones.length, 2);
    assert.equal(
      milestones.reduce((sum, milestone) => sum + Number(milestone.amount), 0),
      300000
    );

    await assert.rejects(
      prisma.agreement.update({
        where: { id: accepted.id },
        data: { timeline: 'Changed after acceptance' },
      })
    );

    const amendment = expect(
      await request(app)
        .post(`/api/homeowner/agreements/${accepted.id}/amend`)
        .set('Cookie', homeowner.cookies)
        .send({ reason: 'Timeline clarification', timeline: '10 weeks' }),
      201
    ).agreement;
    assert.equal(amendment.version, 2);
    assert.equal(amendment.previousVersionId, accepted.id);
    assert.equal(amendment.status, 'awaiting_homeowner');
    assert.equal(amendment.timeline, '10 weeks');
    assert.equal(amendment.homeownerAcceptedAt, null);

    expect(
      await request(app)
        .post(`/api/homeowner/agreements/${amendment.id}/accept`)
        .set('Cookie', homeowner.cookies)
        .send({}),
      200
    );
    expect(
      await request(app)
        .post(`/api/contractor/agreements/${amendment.id}/accept`)
        .set('Cookie', contractors[0].cookies)
        .send({}),
      200
    );

    const actions = (await prisma.auditLog.findMany()).map((entry) => entry.action);
    for (const action of [
      'brief.submit',
      'scope.create',
      'brief.invite',
      'quote.submit',
      'quote.select',
      'agreement.create',
      'agreement.homeowner_accept',
      'agreement.contractor_accept',
      'agreement.amend',
    ]) {
      assert.ok(actions.includes(action), `Missing audit action ${action}`);
    }
  });

  test('amended versions stay linked to the project and the latest accepted terms drive payments', async () => {
    const { admin, homeowner, scope, invitations, contractors } = await setupWorkflow({ quoteCount: 1 });
    const contractor = contractors[0];
    const quote = await submitQuote(contractor, invitations[0].id, quoteInput(scope.id));
    await approve('quote', quote.id, admin);

    const selected = expect(
      await request(app)
        .post(`/api/homeowner/quotes/${quote.id}/select`)
        .set('Cookie', homeowner.cookies)
        .send({ reason: 'Best documented scope fit' }),
      200
    );
    await prisma.agreement.update({
      where: { id: selected.agreement.id },
      data: { homeownerFeeRate: 0.08, contractorFeeRate: 0.15 },
    });
    expect(
      await request(app)
        .post(`/api/homeowner/agreements/${selected.agreement.id}/accept`)
        .set('Cookie', homeowner.cookies)
        .send({}),
      200
    );
    const accepted = expect(
      await request(app)
        .post(`/api/contractor/agreements/${selected.agreement.id}/accept`)
        .set('Cookie', contractor.cookies)
        .send({}),
      200
    ).agreement;
    const project = await prisma.project.findUnique({ where: { quoteId: quote.id } });
    assert.equal(accepted.projectId, project.id);

    const amendment = expect(
      await request(app)
        .post(`/api/homeowner/agreements/${accepted.id}/amend`)
        .set('Cookie', homeowner.cookies)
        .send({ reason: 'Timeline clarification', timeline: '10 weeks' }),
      201
    ).agreement;
    assert.equal(amendment.version, 2);
    assert.equal(amendment.projectId, project.id);

    expect(
      await request(app)
        .post(`/api/homeowner/agreements/${amendment.id}/accept`)
        .set('Cookie', homeowner.cookies)
        .send({}),
      200
    );
    const latest = expect(
      await request(app)
        .post(`/api/contractor/agreements/${amendment.id}/accept`)
        .set('Cookie', contractor.cookies)
        .send({}),
      200
    ).agreement;
    assert.equal(latest.projectId, project.id);

    const [milestone] = await prisma.milestone.findMany({
      where: { projectId: project.id },
      orderBy: { sequence: 'asc' },
    });
    await prisma.milestone.update({ where: { id: milestone.id }, data: { status: 'awaiting_payment' } });
    expect(await request(app).post(`/api/admin/milestones/${milestone.id}/fund`).set('Cookie', admin.cookies).send({ amount: 150000, reference: 'FUND-AMEND', note: 'ok' }), 201);
    expect(await request(app).post(`/api/contractor/milestones/${milestone.id}/start`).set('Cookie', contractor.cookies).send({ reason: 'start' }), 200);
    await prisma.milestoneProof.create({ data: { milestoneId: milestone.id, uploadedById: contractor.id, storagePath: 'private/t.png', mimeType: 'image/png', size: 1, caption: 'p' } });
    expect(await request(app).post(`/api/contractor/milestones/${milestone.id}/submit`).set('Cookie', contractor.cookies).send({ reason: 'done' }), 200);
    expect(await request(app).post(`/api/homeowner/milestones/${milestone.id}/approve`).set('Cookie', homeowner.cookies).send({ reason: 'ok' }), 200);
    const released = expect(await request(app).post(`/api/admin/milestones/${milestone.id}/release`).set('Cookie', admin.cookies).send({ amount: 127500, reference: 'REL-AMEND' }), 201).milestone;
    assert.equal(released.status, 'released');
    const fee = await prisma.paymentLedgerEntry.findFirst({ where: { milestoneId: milestone.id, type: 'contractor_fee' } });
    assert.equal(Number(fee.amount), 22500); // 15% snapshot rate
  });

  test('other homeowners cannot view quotes or agreements', async () => {
    const { invitations, scope, contractors, homeowner, otherHomeowner } = await setupWorkflow();
    const quote = await submitQuote(contractors[0], invitations[0].id, quoteInput(scope.id));

    expect(
      await request(app)
        .get(`/api/homeowner/quotes/${quote.id}`)
        .set('Cookie', otherHomeowner.cookies),
      404
    );
    expect(
      await request(app)
        .get('/api/homeowner/agreements')
        .set('Cookie', otherHomeowner.cookies),
      200
    );
    assert.ok(homeowner.user.id !== otherHomeowner.user.id);
  });
});
