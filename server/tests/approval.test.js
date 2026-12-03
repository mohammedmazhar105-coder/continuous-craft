import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { CONTRACTOR_PRIVATE_FIELDS } from '../src/constants.js';
import {
  approve,
  contractorInput,
  cookiesFor,
  createAdmin,
  packageInput,
  resetDb,
  tinyPng,
} from './helpers.js';

beforeEach(async () => {
  await resetDb();
});

describe('server-side permissions', () => {
  test('unauthenticated admin requests are rejected', async () => {
    const response = await request(app).post('/api/admin/contractors').send(contractorInput());
    assert.equal(response.status, 401);
  });

  test('non-admin tokens cannot use admin, contractor or approval routes', async () => {
    const cookies = await cookiesFor('homeowner');
    const endpoints = [
      request(app).post('/api/admin/contractors').set('Cookie', cookies).send(contractorInput()),
      request(app).get('/api/admin/approval-queue').set('Cookie', cookies),
      request(app).get('/api/contractor/me').set('Cookie', cookies),
    ];
    for (const endpoint of endpoints) {
      const response = await endpoint;
      assert.equal(response.status, 403);
    }
  });
});

describe('pending by default and approval queue', () => {
  test('new items are pending and absent from the public website', async () => {
    const admin = await createAdmin();
    const created = await request(app)
      .post('/api/admin/contractors')
      .set('Cookie', admin.cookies)
      .send(contractorInput());
    assert.equal(created.status, 201);
    assert.equal(created.body.contractor.approvalStatus, 'pending');
    assert.equal(created.body.contractor.hasLiveVersion, false);

    const pkg = await request(app)
      .post('/api/admin/packages')
      .set('Cookie', admin.cookies)
      .send(packageInput(created.body.contractor.id));
    assert.equal(pkg.status, 201);
    assert.equal(pkg.body.package.approvalStatus, 'pending');

    const publicList = await request(app).get('/api/public/contractors');
    assert.equal(publicList.status, 200);
    assert.deepEqual(publicList.body.contractors, []);

    const queue = await request(app).get('/api/admin/approval-queue').set('Cookie', admin.cookies);
    assert.equal(queue.status, 200);
    assert.equal(queue.body.items.length, 2);
    assert.deepEqual(
      queue.body.items.map((item) => item.type).sort(),
      ['contractor', 'package']
    );
  });

  test('draft items can be saved without entering the pending queue', async () => {
    const admin = await createAdmin();
    const response = await request(app)
      .post('/api/admin/contractors')
      .set('Cookie', admin.cookies)
      .send({ ...contractorInput(), saveAsDraft: true });
    assert.equal(response.body.contractor.approvalStatus, 'draft');

    const queue = await request(app).get('/api/admin/approval-queue').set('Cookie', admin.cookies);
    assert.equal(queue.body.items.length, 0);
  });

  test('approval creates a live snapshot and public visibility needs active + level >= 1', async () => {
    const admin = await createAdmin();
    const created = await request(app)
      .post('/api/admin/contractors')
      .set('Cookie', admin.cookies)
      .send(contractorInput({ status: 'inactive', verificationLevel: 0 }));

    await approve('contractor', created.body.contractor.id, admin);
    let list = await request(app).get('/api/public/contractors');
    assert.equal(list.body.contractors.length, 0, 'inactive/unverified contractor must stay hidden');

    await request(app)
      .put(`/api/admin/contractors/${created.body.contractor.id}`)
      .set('Cookie', admin.cookies)
      .send({ status: 'active', verificationLevel: 1 });
    const resubmitted = await request(app)
      .get('/api/admin/approval-queue')
      .set('Cookie', admin.cookies);
    assert.ok(resubmitted.body.items.some((item) => item.type === 'contractor'));

    await approve('contractor', created.body.contractor.id, admin);
    list = await request(app).get('/api/public/contractors');
    assert.equal(list.body.contractors.length, 1);
    assert.equal(list.body.contractors[0].businessName, 'Test Interior Works');
  });

  test('private fields never appear in public responses', async () => {
    const admin = await createAdmin();
    const created = await request(app)
      .post('/api/admin/contractors')
      .set('Cookie', admin.cookies)
      .send(contractorInput());
    await approve('contractor', created.body.contractor.id, admin);

    const list = await request(app).get('/api/public/contractors');
    const raw = JSON.stringify(list.body);
    for (const field of CONTRACTOR_PRIVATE_FIELDS) {
      assert.equal(Object.hasOwn(list.body.contractors[0], field), false, `${field} leaked`);
    }
    assert.equal(raw.includes('9000000000'), false);
    assert.equal(raw.includes('test@upi'), false);
    assert.equal(raw.includes('Internal note'), false);
  });
});

describe('approved snapshots', () => {
  test('editing an approved item keeps the old approved version live', async () => {
    const admin = await createAdmin();
    const created = await request(app)
      .post('/api/admin/contractors')
      .set('Cookie', admin.cookies)
      .send(contractorInput({ businessName: 'Original Name' }));
    await approve('contractor', created.body.contractor.id, admin);

    const edit = await request(app)
      .put(`/api/admin/contractors/${created.body.contractor.id}`)
      .set('Cookie', admin.cookies)
      .send({ businessName: 'Edited Name' });
    assert.equal(edit.body.contractor.approvalStatus, 'pending');
    assert.equal(edit.body.contractor.hasLiveVersion, true);

    let list = await request(app).get('/api/public/contractors');
    assert.equal(list.body.contractors[0].businessName, 'Original Name');

    await approve('contractor', created.body.contractor.id, admin);
    list = await request(app).get('/api/public/contractors');
    assert.equal(list.body.contractors[0].businessName, 'Edited Name');
  });

  test('packages and photos are public only after approval', async () => {
    const admin = await createAdmin();
    const contractor = await request(app)
      .post('/api/admin/contractors')
      .set('Cookie', admin.cookies)
      .send(contractorInput());
    const contractorId = contractor.body.contractor.id;
    await approve('contractor', contractorId, admin);

    const pkg = await request(app)
      .post('/api/admin/packages')
      .set('Cookie', admin.cookies)
      .send(packageInput(contractorId));
    const photo = await request(app)
      .post(`/api/admin/contractors/${contractorId}/photos`)
      .set('Cookie', admin.cookies)
      .field('kind', 'portfolio')
      .field('caption', 'A submitted photo')
      .attach('photo', tinyPng, 'test.png');
    assert.equal(photo.status, 201);
    assert.equal(photo.body.photo.approvalStatus, 'pending');

    let packages = await request(app).get(`/api/public/contractors/${contractorId}/packages`);
    let photos = await request(app).get(`/api/public/contractors/${contractorId}/photos`);
    assert.equal(packages.body.packages.length, 0);
    assert.equal(photos.body.photos.length, 0);

    await approve('package', pkg.body.package.id, admin);
    await approve('photo', photo.body.photo.id, admin);

    packages = await request(app).get(`/api/public/contractors/${contractorId}/packages`);
    photos = await request(app).get(`/api/public/contractors/${contractorId}/photos`);
    assert.equal(packages.body.packages.length, 1);
    assert.equal(packages.body.packages[0].name, 'Kitchen package');
    assert.equal(photos.body.photos.length, 1);
    assert.equal(photos.body.photos[0].caption, 'A submitted photo');
  });
});

describe('decisions and history', () => {
  test('reject requires a reason and records who changed the status and when', async () => {
    const admin = await createAdmin();
    const contractor = await request(app)
      .post('/api/admin/contractors')
      .set('Cookie', admin.cookies)
      .send(contractorInput());
    const id = contractor.body.contractor.id;

    const missingReason = await request(app)
      .post(`/api/admin/approvals/contractor/${id}`)
      .set('Cookie', admin.cookies)
      .send({ decision: 'reject', reason: '' });
    assert.equal(missingReason.status, 400);

    const rejected = await request(app)
      .post(`/api/admin/approvals/contractor/${id}`)
      .set('Cookie', admin.cookies)
      .send({ decision: 'reject', reason: 'ID proof was not readable' });
    assert.equal(rejected.status, 200);
    assert.equal(rejected.body.item.approvalStatus, 'rejected');
    assert.equal(rejected.body.item.rejectionReason, 'ID proof was not readable');

    const history = await request(app)
      .get(`/api/admin/approvals/contractor/${id}/history`)
      .set('Cookie', admin.cookies);
    assert.equal(history.body.history.length, 2);
    const decision = history.body.history.at(-1);
    assert.equal(decision.toStatus, 'rejected');
    assert.equal(decision.reason, 'ID proof was not readable');
    assert.equal(decision.actorEmail, admin.user.email);
    assert.ok(decision.changedAt);
  });

  test('pause hides an approved item while keeping its snapshot; resume restores it', async () => {
    const admin = await createAdmin();
    const contractor = await request(app)
      .post('/api/admin/contractors')
      .set('Cookie', admin.cookies)
      .send(contractorInput());
    const id = contractor.body.contractor.id;
    await approve('contractor', id, admin);

    const paused = await request(app)
      .post(`/api/admin/approvals/contractor/${id}`)
      .set('Cookie', admin.cookies)
      .send({ decision: 'pause', reason: 'Account under review' });
    assert.equal(paused.body.item.approvalStatus, 'paused');
    assert.equal(paused.body.item.hasLiveVersion, true);
    assert.equal((await request(app).get('/api/public/contractors')).body.contractors.length, 0);

    const resumed = await request(app)
      .post(`/api/admin/approvals/contractor/${id}`)
      .set('Cookie', admin.cookies)
      .send({ decision: 'resume', reason: '' });
    assert.equal(resumed.body.item.approvalStatus, 'approved');
    assert.equal((await request(app).get('/api/public/contractors')).body.contractors.length, 1);
  });

  test('status changes write audit entries', async () => {
    const admin = await createAdmin();
    const contractor = await request(app)
      .post('/api/admin/contractors')
      .set('Cookie', admin.cookies)
      .send(contractorInput());
    await approve('contractor', contractor.body.contractor.id, admin);

    const logs = await prisma.auditLog.findMany({
      where: { targetId: contractor.body.contractor.id },
      orderBy: { createdAt: 'asc' },
    });
    assert.deepEqual(
      logs.map((log) => log.action),
      ['contractor.create', 'contractor.approve']
    );
    assert.ok(logs.every((log) => log.actorId === admin.user.id));
  });
});

describe('contractor self-service', () => {
  test('a contractor can submit their own data but cannot use admin routes or edit others', async () => {
    const admin = await createAdmin();
    const contractor = await request(app)
      .post('/api/admin/contractors')
      .set('Cookie', admin.cookies)
      .send(contractorInput());
    const contractorId = contractor.body.contractor.id;

    const password = 'ContractorPass123!';
    const loginUser = await request(app)
      .post('/api/admin/contractor-users')
      .set('Cookie', admin.cookies)
      .send({ contractorId, email: 'contractor@test.local', password });
    assert.equal(loginUser.status, 201);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'contractor@test.local', password });
    assert.equal(login.status, 200);
    const cookies = login.headers['set-cookie'];

    const denied = await request(app).get('/api/admin/contractors').set('Cookie', cookies);
    assert.equal(denied.status, 403);

    const me = await request(app).get('/api/contractor/me').set('Cookie', cookies);
    assert.equal(me.status, 200);
    assert.equal(me.body.contractor.id, contractorId);
    // Contractor self-service must never receive admin-only or internal fields.
    assert.equal(Object.hasOwn(me.body.contractor, 'adminNotes'), false);
    assert.equal(Object.hasOwn(me.body.contractor, 'userId'), false);

    const adminView = await request(app)
      .get(`/api/admin/contractors/${contractorId}`)
      .set('Cookie', admin.cookies);
    assert.equal(adminView.status, 200);
    assert.equal(adminView.body.contractor.adminNotes, 'Internal note');

    const edited = await request(app)
      .put('/api/contractor/profile')
      .set('Cookie', cookies)
      .send({ businessName: 'Submitted By Contractor', saveAsDraft: false });
    assert.equal(edited.body.contractor.approvalStatus, 'pending');

    const submittedPackage = await request(app)
      .post('/api/contractor/packages')
      .set('Cookie', cookies)
      .send({
        name: 'Self submitted package',
        category: 'Kitchen',
        level: 'basic',
        amount: 1000,
      });
    assert.equal(submittedPackage.status, 201);
    assert.equal(submittedPackage.body.package.approvalStatus, 'pending');

    const other = await request(app)
      .post('/api/admin/contractors')
      .set('Cookie', admin.cookies)
      .send(contractorInput({ businessName: 'Other contractor' }));
    const otherPackage = await request(app)
      .post('/api/admin/packages')
      .set('Cookie', admin.cookies)
      .send(packageInput(other.body.contractor.id));
    const crossEdit = await request(app)
      .put(`/api/contractor/packages/${otherPackage.body.package.id}`)
      .set('Cookie', cookies)
      .send({ name: 'Hijacked', category: 'Kitchen', level: 'basic' });
    assert.equal(crossEdit.status, 404);
  });
});
