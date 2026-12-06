import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { approve, contractorInput, createAdmin, createHomeowner, resetDb } from './helpers.js';

beforeEach(async () => {
  await resetDb();
});

const VALID_UDYAM = 'UDYAM-XX-00-0000000';
const OTHER_UDYAM = 'UDYAM-YY-11-1111111';
const password = 'ContractorPass123!';

function expect(response, status) {
  assert.equal(response.status, status, `${response.body?.error || ''} ${response.text || ''}`);
  return response.body;
}

async function createContractor(admin, overrides = {}) {
  const body = expect(
    await request(app)
      .post('/api/admin/contractors')
      .set('Cookie', admin.cookies)
      .send(contractorInput(overrides)),
    201
  );
  return body.contractor;
}

async function contractorCookies(admin, contractorId, email = 'udyam-contractor@test.local') {
  expect(
    await request(app)
      .post('/api/admin/contractor-users')
      .set('Cookie', admin.cookies)
      .send({ contractorId, email, password }),
    201
  );
  const response = await request(app).post('/api/auth/login').send({ email, password });
  expect(response, 200);
  return response.headers['set-cookie'];
}

function checkUdyam(admin, contractorId, checked) {
  return request(app)
    .post(`/api/admin/verification/contractors/${contractorId}/udyam-check`)
    .set('Cookie', admin.cookies)
    .send({ checked });
}

describe('Udyam number is optional', () => {
  test('an admin can create, submit and approve a contractor with no Udyam number', async () => {
    const admin = await createAdmin();
    const contractor = await createContractor(admin, { udyamNumber: '' });
    assert.equal(contractor.udyamNumber, '');

    await approve('contractor', contractor.id, admin);

    const publicList = expect(await request(app).get('/api/public/contractors'), 200);
    assert.ok(publicList.contractors.some((item) => item.id === contractor.id));
    assert.equal(/udyam/i.test(JSON.stringify(publicList)), false);
  });

  test('a contractor can save their profile without a Udyam number', async () => {
    const admin = await createAdmin();
    const contractor = await createContractor(admin, { udyamNumber: VALID_UDYAM });
    const cookies = await contractorCookies(admin, contractor.id);

    const saved = expect(
      await request(app)
        .put('/api/contractor/profile')
        .set('Cookie', cookies)
        .send({ businessName: 'Saved Without Udyam', udyamNumber: '', saveAsDraft: false }),
      200
    );
    assert.equal(saved.contractor.udyamNumber, '');
  });
});

describe('Udyam number format is loosely validated when supplied', () => {
  test('admin create rejects a malformed number and accepts the documented shape', async () => {
    const admin = await createAdmin();

    expect(
      await request(app)
        .post('/api/admin/contractors')
        .set('Cookie', admin.cookies)
        .send(contractorInput({ udyamNumber: '12345' })),
      400
    );

    const created = await createContractor(admin, { udyamNumber: VALID_UDYAM });
    assert.equal(created.udyamNumber, VALID_UDYAM);
  });

  test('admin update rejects a malformed number and allows clearing it', async () => {
    const admin = await createAdmin();
    const contractor = await createContractor(admin, { udyamNumber: VALID_UDYAM });

    expect(
      await request(app)
        .put(`/api/admin/contractors/${contractor.id}`)
        .set('Cookie', admin.cookies)
        .send({ udyamNumber: '12345' }),
      400
    );

    const cleared = expect(
      await request(app)
        .put(`/api/admin/contractors/${contractor.id}`)
        .set('Cookie', admin.cookies)
        .send({ udyamNumber: '' }),
      200
    );
    assert.equal(cleared.contractor.udyamNumber, '');
  });

  test('contractor self-service rejects a malformed number and accepts the documented shape', async () => {
    const admin = await createAdmin();
    const contractor = await createContractor(admin, { udyamNumber: '' });
    const cookies = await contractorCookies(admin, contractor.id);

    expect(
      await request(app)
        .put('/api/contractor/profile')
        .set('Cookie', cookies)
        .send({ businessName: 'Contractor Works', udyamNumber: '12345', saveAsDraft: false }),
      400
    );

    const saved = expect(
      await request(app)
        .put('/api/contractor/profile')
        .set('Cookie', cookies)
        .send({ businessName: 'Contractor Works', udyamNumber: VALID_UDYAM, saveAsDraft: false }),
      200
    );
    assert.equal(saved.contractor.udyamNumber, VALID_UDYAM);
  });
});

describe('Udyam check is an admin-only flag', () => {
  test('an admin can mark and clear the check with actor and timestamp', async () => {
    const admin = await createAdmin();
    const contractor = await createContractor(admin, { udyamNumber: VALID_UDYAM });
    const beforeLevel = contractor.verificationLevel;
    const beforeStatus = contractor.approvalStatus;

    const checked = expect(await checkUdyam(admin, contractor.id, true), 200);
    assert.equal(checked.contractor.udyamChecked, true);
    assert.ok(checked.contractor.udyamCheckedAt);
    assert.equal(checked.contractor.udyamCheckedByEmail, admin.user.email);
    assert.equal(checked.contractor.verificationLevel, beforeLevel);
    assert.equal(checked.contractor.approvalStatus, beforeStatus);

    const queue = expect(
      await request(app)
        .get('/api/admin/verification/contractors')
        .set('Cookie', admin.cookies),
      200
    );
    const queued = queue.contractors.find((item) => item.id === contractor.id);
    assert.equal(queued.udyamChecked, true);
    assert.equal(queued.udyamCheckedByEmail, admin.user.email);
    assert.ok(queued.udyamCheckedAt);

    const cleared = expect(await checkUdyam(admin, contractor.id, false), 200);
    assert.equal(cleared.contractor.udyamChecked, false);
    assert.equal(cleared.contractor.udyamCheckedAt, null);
    assert.equal(cleared.contractor.udyamCheckedByEmail, null);
    assert.equal(cleared.contractor.verificationLevel, beforeLevel);
  });

  test('the check cannot be set when no Udyam number is on file', async () => {
    const admin = await createAdmin();
    const contractor = await createContractor(admin, { udyamNumber: '' });
    expect(await checkUdyam(admin, contractor.id, true), 400);
  });

  test('homeowners and contractors cannot use the check endpoint', async () => {
    const admin = await createAdmin();
    const contractor = await createContractor(admin, { udyamNumber: VALID_UDYAM });
    const homeowner = await createHomeowner();
    const cookies = await contractorCookies(admin, contractor.id);

    expect(
      await request(app)
        .post(`/api/admin/verification/contractors/${contractor.id}/udyam-check`)
        .set('Cookie', homeowner.cookies)
        .send({ checked: true }),
      403
    );
    expect(
      await request(app)
        .post(`/api/admin/verification/contractors/${contractor.id}/udyam-check`)
        .set('Cookie', cookies)
        .send({ checked: true }),
      403
    );
  });

  test('changing or removing the Udyam number clears the check', async () => {
    const admin = await createAdmin();
    const contractor = await createContractor(admin, { udyamNumber: VALID_UDYAM });
    await checkUdyam(admin, contractor.id, true);

    const unchanged = expect(
      await request(app)
        .put(`/api/admin/contractors/${contractor.id}`)
        .set('Cookie', admin.cookies)
        .send({ udyamNumber: VALID_UDYAM }),
      200
    );
    assert.equal(unchanged.contractor.udyamChecked, true);

    const changed = expect(
      await request(app)
        .put(`/api/admin/contractors/${contractor.id}`)
        .set('Cookie', admin.cookies)
        .send({ udyamNumber: OTHER_UDYAM }),
      200
    );
    assert.equal(changed.contractor.udyamChecked, false);
    assert.equal(changed.contractor.udyamCheckedAt, null);

    await checkUdyam(admin, contractor.id, true);
    const removed = expect(
      await request(app)
        .put(`/api/admin/contractors/${contractor.id}`)
        .set('Cookie', admin.cookies)
        .send({ udyamNumber: '' }),
      200
    );
    assert.equal(removed.contractor.udyamChecked, false);
    assert.equal(removed.contractor.udyamCheckedAt, null);
  });

  test('the check is not exposed to the public or the contractor self view', async () => {
    const admin = await createAdmin();
    const contractor = await createContractor(admin, { udyamNumber: VALID_UDYAM });
    const cookies = await contractorCookies(admin, contractor.id);
    await approve('contractor', contractor.id, admin);
    await checkUdyam(admin, contractor.id, true);

    const publicList = expect(await request(app).get('/api/public/contractors'), 200);
    const publicContractor = publicList.contractors.find((item) => item.id === contractor.id);
    assert.ok(publicContractor);
    assert.equal(Object.hasOwn(publicContractor, 'udyamNumber'), false);
    assert.equal(Object.hasOwn(publicContractor, 'udyamChecked'), false);
    assert.equal(/udyam|verified/i.test(JSON.stringify(publicContractor)), false);

    const me = expect(
      await request(app).get('/api/contractor/me').set('Cookie', cookies),
      200
    );
    assert.equal(Object.hasOwn(me.contractor, 'udyamChecked'), false);
    assert.equal(Object.hasOwn(me.contractor, 'udyamCheckedAt'), false);
    assert.equal(Object.hasOwn(me.contractor, 'udyamCheckedByEmail'), false);
  });

  test('the check does not affect verification level filters, search or approval', async () => {
    const admin = await createAdmin();
    const checked = await createContractor(admin, {
      businessName: 'Checked Contractor',
      udyamNumber: VALID_UDYAM,
      verificationLevel: 1,
    });
    const unchecked = await createContractor(admin, {
      businessName: 'Unchecked Contractor',
      udyamNumber: OTHER_UDYAM,
      verificationLevel: 1,
    });
    await checkUdyam(admin, checked.id, true);

    const levelOne = expect(
      await request(app)
        .get('/api/admin/verification/contractors?level=1')
        .set('Cookie', admin.cookies),
      200
    );
    assert.ok(levelOne.contractors.some((item) => item.id === checked.id));
    assert.ok(levelOne.contractors.some((item) => item.id === unchecked.id));

    const levelTwo = expect(
      await request(app)
        .get('/api/admin/verification/contractors?level=2')
        .set('Cookie', admin.cookies),
      200
    );
    assert.equal(levelTwo.contractors.some((item) => item.id === checked.id), false);

    const search = expect(
      await request(app)
        .get(`/api/admin/users?search=${encodeURIComponent(VALID_UDYAM)}`)
        .set('Cookie', admin.cookies),
      200
    );
    assert.equal(search.users.length, 0);

    await approve('contractor', checked.id, admin);
    const publicList = expect(await request(app).get('/api/public/contractors'), 200);
    assert.ok(publicList.contractors.some((item) => item.id === checked.id));
  });
});
