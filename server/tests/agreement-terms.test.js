import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { createAdmin, createHomeowner, resetDb } from './helpers.js';
import { CONTRACTOR_PLATFORM_TERMS_VERSION } from '../src/services/contractorTerms.js';
import { agreementPdfBuffer } from '../src/services/agreementPdf.js';
import { AGREEMENT_TERMS } from '../src/services/workflow.js';
import bcrypt from 'bcryptjs';

test.beforeEach(resetDb);

test('homeowner can download accepted agreement PDF and contractor can accept platform terms once', async () => {
  const admin = await createAdmin({ email: 'admin-terms@test.local' });
  const homeowner = await createHomeowner({ email: 'ho-terms@test.local' });

  const contractorEmail = 'co-terms@test.local';
  const contractorPassword = 'TestPassword123!';
  const contractorUser = await prisma.user.create({
    data: { email: contractorEmail, passwordHash: await bcrypt.hash(contractorPassword, 12), role: 'contractor', status: 'active', name: 'Builder' },
  });
  const contractorProfile = await prisma.contractorProfile.create({
    data: {
      userId: contractorUser.id,
      businessName: 'Builder Co',
      areasServed: ['Chennai'],
      specialities: ['Kitchen'],
      yearsWorking: 3,
      teamSize: 2,
      verificationLevel: 2,
      status: 'active',
      approvalStatus: 'approved',
      references: [],
    },
  });

  const contractorLogin = await request(app).post('/api/auth/login').send({ email: contractorEmail, password: contractorPassword });
  assert.equal(contractorLogin.status, 200);
  const contractorCookies = contractorLogin.headers['set-cookie'];

  const before = await request(app).get('/api/contractor/platform-terms').set('Cookie', contractorCookies);
  assert.equal(before.status, 200);
  assert.equal(before.body.accepted, false);
  assert.equal(before.body.version, CONTRACTOR_PLATFORM_TERMS_VERSION);

  const accept = await request(app).post('/api/contractor/platform-terms/accept').set('Cookie', contractorCookies).send({});
  assert.equal(accept.status, 200);
  assert.equal(accept.body.accepted, true);
  assert.equal(accept.body.acceptedVersion, CONTRACTOR_PLATFORM_TERMS_VERSION);
  assert.ok(accept.body.acceptedAt);

  const after = await request(app).get('/api/contractor/platform-terms').set('Cookie', contractorCookies);
  assert.equal(after.body.accepted, true);
  assert.equal(after.body.acceptedAt, accept.body.acceptedAt);

  const accept2 = await request(app).post('/api/contractor/platform-terms/accept').set('Cookie', contractorCookies).send({});
  assert.equal(accept2.status, 200);
  assert.equal(accept2.body.acceptedAt, accept.body.acceptedAt);

  // The accepted copy can be viewed/downloaded, and the version/time are stored.
  const termsPdf = await request(app)
    .get('/api/contractor/platform-terms/pdf')
    .set('Cookie', contractorCookies)
    .buffer(true)
    .parse((res, cb) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
  assert.equal(termsPdf.status, 200);
  assert.match(String(termsPdf.headers['content-type']), /application\/pdf/);
  assert.equal(termsPdf.body.slice(0, 4).toString(), '%PDF');
  const termsText = termsPdf.body.toString('utf8');
  assert.ok(termsText.includes(CONTRACTOR_PLATFORM_TERMS_VERSION));
  assert.ok(termsText.includes('Accepted at:'));

  const brief = await prisma.brief.create({ data: { homeownerId: homeowner.user.id, title: 'Test brief', status: 'open', budgetMin: 0, budgetMax: 1000 } });
  const quote = await prisma.quote.create({ data: { briefId: brief.id, contractorId: contractorProfile.id, approvalStatus: 'approved', amount: 1000, labourCost: 500, materialCost: 500, scope: 's', lineItems: [], proposedStages: [{name:'Stage 1',amount:1000,sequence:1}], exclusions: [], validUntil: new Date('2030-01-01') } });
  const agreement = await prisma.agreement.create({
    data: {
      briefId: brief.id,
      quoteId: quote.id,
      homeownerId: homeowner.user.id,
      contractorId: contractorUser.id,
      status: 'accepted',
      version: 1,
      agreedAmount: 1000,
      timeline: '2 weeks',
      scopeSnapshot: { includedWork: ['Kitchen'] },
      stageSnapshot: [{ name: 'Stage 1', amount: 1000, sequence: 1 }],
      homeownerFeeRate: 0,
      contractorFeeRate: 0.1,
      feeTerms: 'No platform fee applies to the homeowner.',
      paymentTerms: 'Paid to Continuous Craft.',
      cancellationConditions: 'Test',
      issueResolution: 'Test',
      homeownerAcceptedAt: new Date(),
      contractorAcceptedAt: new Date(),
      acceptedAt: new Date(),
    },
  });

  // Not asked again per project: status stays accepted for the same contractor.
  const afterProject = await request(app).get('/api/contractor/platform-terms').set('Cookie', contractorCookies);
  assert.equal(afterProject.status, 200);
  assert.equal(afterProject.body.accepted, true);
  assert.equal(afterProject.body.acceptedVersion, CONTRACTOR_PLATFORM_TERMS_VERSION);
  assert.equal(afterProject.body.acceptedAt, accept.body.acceptedAt);

  const pdf = await request(app)
    .get(`/api/homeowner/agreements/${agreement.id}/pdf`)
    .set('Cookie', homeowner.cookies)
    .buffer(true)
    .parse((res, cb) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
  assert.equal(pdf.status, 200);
  assert.match(String(pdf.headers['content-type']), /application\/pdf/);
  assert.ok(Buffer.isBuffer(pdf.body));
  assert.equal(pdf.body.slice(0, 4).toString(), '%PDF');
  assert.ok(pdf.body.length > 200);

  // The PDF must include the full agreement record, not a fixed 45-line slice.
  const full = agreementPdfBuffer({
    id: agreement.id,
    version: 2,
    status: 'accepted',
    agreedAmount: 300000,
    timeline: '10 weeks',
    scopeSnapshot: { includedWork: ['Kitchen cabinets', 'Countertop'], excludedWork: ['Plumbing'] },
    paymentTerms: AGREEMENT_TERMS.paymentTerms,
    homeownerFeeRate: 0.05,
    contractorFeeRate: 0.1,
    feeTerms:
      'Proposed homeowner fee: 5%. Proposed contractor fee: 10%. These are proposed business terms only and are not represented as legally approved.',
    warranty: '1 year on workmanship',
    cancellationConditions: AGREEMENT_TERMS.paymentTerms,
    issueResolution: 'The team reviews every issue and records a written decision after checking the evidence.',
    homeownerAcceptedAt: '2026-01-01T00:00:00.000Z',
    contractorAcceptedAt: '2026-01-02T00:00:00.000Z',
  }).toString('utf8');
  for (const needle of [
    'Cancellation:',
    'Issue resolution:',
    'Homeowner accepted at: 2026-01-01T00:00:00.000Z',
    'Contractor accepted at: 2026-01-02T00:00:00.000Z',
    'Generated at:',
  ]) {
    assert.ok(full.includes(needle), `agreement PDF missing: ${needle}`);
  }
  assert.ok((full.match(/\/Type \/Page\b/g) || []).length >= 2, 'long agreement should paginate');

  const other = await createHomeowner({ email: 'other-ho@test.local' });
  const forbidden = await request(app).get(`/api/homeowner/agreements/${agreement.id}/pdf`).set('Cookie', other.cookies);
  assert.equal(forbidden.status, 404);
});

test('contractor can download their own project agreement PDF but others cannot', async () => {
  const homeowner = await createHomeowner({ email: 'ho-pdf@test.local' });

  const contractorPassword = 'TestPassword123!';
  const contractorUser = await prisma.user.create({
    data: { email: 'co-pdf@test.local', passwordHash: await bcrypt.hash(contractorPassword, 12), role: 'contractor', status: 'active', name: 'Builder' },
  });
  const contractorProfile = await prisma.contractorProfile.create({
    data: {
      userId: contractorUser.id,
      businessName: 'Builder Co',
      areasServed: ['Chennai'],
      specialities: ['Kitchen'],
      yearsWorking: 3,
      teamSize: 2,
      verificationLevel: 2,
      status: 'active',
      approvalStatus: 'approved',
      references: [],
    },
  });
  const contractorLogin = await request(app).post('/api/auth/login').send({ email: 'co-pdf@test.local', password: contractorPassword });
  assert.equal(contractorLogin.status, 200);
  const contractorCookies = contractorLogin.headers['set-cookie'];

  const brief = await prisma.brief.create({ data: { homeownerId: homeowner.user.id, title: 'PDF brief', status: 'open', budgetMin: 0, budgetMax: 1000 } });
  const quote = await prisma.quote.create({ data: { briefId: brief.id, contractorId: contractorProfile.id, approvalStatus: 'approved', amount: 1000, labourCost: 500, materialCost: 500, scope: 's', lineItems: [], proposedStages: [{name:'Stage 1',amount:1000,sequence:1}], exclusions: [], validUntil: new Date('2030-01-01') } });
  const agreement = await prisma.agreement.create({
    data: {
      briefId: brief.id,
      quoteId: quote.id,
      homeownerId: homeowner.user.id,
      contractorId: contractorUser.id,
      status: 'accepted',
      version: 1,
      agreedAmount: 1000,
      timeline: '2 weeks',
      scopeSnapshot: { includedWork: ['Kitchen'] },
      stageSnapshot: [{ name: 'Stage 1', amount: 1000, sequence: 1 }],
      homeownerFeeRate: 0,
      contractorFeeRate: 0.1,
      feeTerms: 'No platform fee applies to the homeowner.',
      paymentTerms: 'Paid to Continuous Craft.',
      cancellationConditions: 'Test',
      issueResolution: 'Test',
      homeownerAcceptedAt: new Date(),
      contractorAcceptedAt: new Date(),
      acceptedAt: new Date(),
    },
  });

  const pdf = await request(app)
    .get(`/api/contractor/agreements/${agreement.id}/pdf`)
    .set('Cookie', contractorCookies)
    .buffer(true)
    .parse((res, cb) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
  assert.equal(pdf.status, 200);
  assert.match(String(pdf.headers['content-type']), /application\/pdf/);
  assert.equal(pdf.body.slice(0, 4).toString(), '%PDF');

  const otherContractorUser = await prisma.user.create({
    data: { email: 'co-other@test.local', passwordHash: await bcrypt.hash(contractorPassword, 12), role: 'contractor', status: 'active', name: 'Other Builder' },
  });
  await prisma.contractorProfile.create({
    data: { userId: otherContractorUser.id, businessName: 'Other Co', areasServed: ['Chennai'], specialities: ['Bath'], yearsWorking: 2, teamSize: 1, verificationLevel: 1, status: 'active', approvalStatus: 'approved', references: [] },
  });
  const otherLogin = await request(app).post('/api/auth/login').send({ email: 'co-other@test.local', password: contractorPassword });
  const otherForbidden = await request(app).get(`/api/contractor/agreements/${agreement.id}/pdf`).set('Cookie', otherLogin.headers['set-cookie']);
  assert.equal(otherForbidden.status, 404);

  const otherHomeowner = await createHomeowner({ email: 'ho-other-pdf@test.local' });
  const homeownerForbidden = await request(app).get(`/api/contractor/agreements/${agreement.id}/pdf`).set('Cookie', otherHomeowner.cookies);
  assert.equal(homeownerForbidden.status, 403);
});

test('agreement PDF routes reject malformed ids with a clean 400', async () => {
  const homeowner = await createHomeowner({ email: 'ho-badid@test.local' });
  const contractorPassword = 'TestPassword123!';
  const contractorUser = await prisma.user.create({
    data: { email: 'co-badid@test.local', passwordHash: await bcrypt.hash(contractorPassword, 12), role: 'contractor', status: 'active', name: 'Builder' },
  });
  await prisma.contractorProfile.create({
    data: { userId: contractorUser.id, businessName: 'Builder Co', areasServed: ['Chennai'], specialities: ['Kitchen'], yearsWorking: 3, teamSize: 2, verificationLevel: 2, status: 'active', approvalStatus: 'approved', references: [] },
  });
  const login = await request(app).post('/api/auth/login').send({ email: 'co-badid@test.local', password: contractorPassword });

  const badHomeowner = await request(app).get('/api/homeowner/agreements/not-a-uuid/pdf').set('Cookie', homeowner.cookies);
  assert.equal(badHomeowner.status, 400);
  assert.equal(badHomeowner.body.error, 'Invalid id');

  const badContractor = await request(app).get('/api/contractor/agreements/not-a-uuid/pdf').set('Cookie', login.headers['set-cookie']);
  assert.equal(badContractor.status, 400);
  assert.equal(badContractor.body.error, 'Invalid id');
});

test('contractor is asked to accept platform terms again when the version changes', async () => {
  const contractorPassword = 'TestPassword123!';
  const contractorUser = await prisma.user.create({
    data: { email: 'co-version@test.local', passwordHash: await bcrypt.hash(contractorPassword, 12), role: 'contractor', status: 'active', name: 'Builder' },
  });
  await prisma.contractorProfile.create({
    data: {
      userId: contractorUser.id,
      businessName: 'Builder Co',
      areasServed: ['Chennai'],
      specialities: ['Kitchen'],
      yearsWorking: 3,
      teamSize: 2,
      verificationLevel: 2,
      status: 'active',
      approvalStatus: 'approved',
      references: [],
      platformTermsVersion: 'old-version',
      platformTermsAcceptedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  });

  const login = await request(app).post('/api/auth/login').send({ email: 'co-version@test.local', password: contractorPassword });
  assert.equal(login.status, 200);
  const cookies = login.headers['set-cookie'];

  const status = await request(app).get('/api/contractor/platform-terms').set('Cookie', cookies);
  assert.equal(status.status, 200);
  assert.equal(status.body.accepted, false);
  assert.equal(status.body.acceptedVersion, 'old-version');
  assert.equal(status.body.version, CONTRACTOR_PLATFORM_TERMS_VERSION);

  const accept = await request(app).post('/api/contractor/platform-terms/accept').set('Cookie', cookies).send({});
  assert.equal(accept.status, 200);
  assert.equal(accept.body.accepted, true);
  assert.equal(accept.body.acceptedVersion, CONTRACTOR_PLATFORM_TERMS_VERSION);
  assert.notEqual(accept.body.acceptedAt, '2026-01-01T00:00:00.000Z');
});