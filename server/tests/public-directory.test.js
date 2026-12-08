import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { CONTRACTOR_PRIVATE_FIELDS } from '../src/constants.js';
import {
  approve,
  contractorInput,
  createAdmin,
  packageInput,
  resetDb,
  tinyPng,
} from './helpers.js';

beforeEach(async () => {
  await resetDb();
});

async function createPublicContractor(admin, overrides = {}, packageOverrides = []) {
  const created = await request(app)
    .post('/api/admin/contractors')
    .set('Cookie', admin.cookies)
    .send(contractorInput(overrides));
  assert.equal(created.status, 201, created.body.error);
  const id = created.body.contractor.id;
  await approve('contractor', id, admin);

  for (const overridesForPackage of packageOverrides) {
    const pkg = await request(app)
      .post('/api/admin/packages')
      .set('Cookie', admin.cookies)
      .send(packageInput(id, overridesForPackage));
    assert.equal(pkg.status, 201, pkg.body.error);
    await approve('package', pkg.body.package.id, admin);
  }
  return id;
}

async function list(query = '') {
  return request(app).get(`/api/public/contractors${query}`);
}

describe('public contractor directory search, filters and pagination', () => {
  test('filters by area, speciality, package level, verification level and business name', async () => {
    const admin = await createAdmin();
    await createPublicContractor(
      admin,
      {
        businessName: 'Alpha Interiors',
        areasServed: ['Indiranagar'],
        specialities: ['Modular kitchens'],
        verificationLevel: 1,
      },
      [{ level: 'standard', category: 'Kitchen' }]
    );
    await createPublicContractor(
      admin,
      {
        businessName: 'Beta Studio',
        areasServed: ['Whitefield'],
        specialities: ['Wardrobes'],
        verificationLevel: 2,
      },
      [{ level: 'premium', category: 'Wardrobes' }]
    );

    const byArea = await list('?area=Indiranagar');
    assert.equal(byArea.status, 200);
    assert.deepEqual(byArea.body.contractors.map((item) => item.businessName), ['Alpha Interiors']);

    const bySpeciality = await list('?speciality=Wardrobes');
    assert.deepEqual(bySpeciality.body.contractors.map((item) => item.businessName), ['Beta Studio']);

    const byName = await list('?q=alpha');
    assert.deepEqual(byName.body.contractors.map((item) => item.businessName), ['Alpha Interiors']);

    const byPackageLevel = await list('?packageLevel=premium');
    assert.deepEqual(byPackageLevel.body.contractors.map((item) => item.businessName), ['Beta Studio']);

    const byVerificationLevel = await list('?verificationLevel=2');
    assert.deepEqual(byVerificationLevel.body.contractors.map((item) => item.businessName), ['Beta Studio']);

    const combined = await list('?area=Indiranagar&packageLevel=standard');
    assert.deepEqual(combined.body.contractors.map((item) => item.businessName), ['Alpha Interiors']);

    const noMatch = await list('?area=Nowhere');
    assert.equal(noMatch.status, 200);
    assert.deepEqual(noMatch.body.contractors, []);
    assert.equal(noMatch.body.total, 0);
  });

  test('only approved, active contractors at verification level 1 or higher are returned', async () => {
    const admin = await createAdmin();
    await createPublicContractor(admin, { businessName: 'Visible Works' });

    const unapproved = await request(app)
      .post('/api/admin/contractors')
      .set('Cookie', admin.cookies)
      .send(contractorInput({ businessName: 'Pending Works' }));
    assert.equal(unapproved.status, 201);

    await createPublicContractor(admin, {
      businessName: 'Inactive Works',
      status: 'inactive',
    });
    await createPublicContractor(admin, {
      businessName: 'Unverified Works',
      verificationLevel: 0,
    });

    const response = await list();
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.contractors.map((item) => item.businessName), ['Visible Works']);
  });

  test('paginates and caps the page size', async () => {
    const admin = await createAdmin();
    for (const name of ['Page One', 'Page Two', 'Page Three']) {
      await createPublicContractor(admin, { businessName: name });
    }

    const capped = await list('?pageSize=1000');
    assert.equal(capped.status, 200);
    assert.equal(capped.body.pageSize, 24);
    assert.equal(capped.body.contractors.length, 3);

    const secondPage = await list('?page=2&pageSize=2');
    assert.equal(secondPage.body.total, 3);
    assert.equal(secondPage.body.totalPages, 2);
    assert.equal(secondPage.body.contractors.length, 1);

    const pastEnd = await list('?page=99&pageSize=2');
    assert.equal(pastEnd.status, 200);
    assert.deepEqual(pastEnd.body.contractors, []);
  });

  test('includes small approved package and photo previews in the list response', async () => {
    const admin = await createAdmin();
    const id = await createPublicContractor(
      admin,
      { businessName: 'Preview Works' },
      [
        { level: 'basic', amount: 100000 },
        { level: 'standard', amount: 200000 },
        { level: 'premium', amount: 300000 },
        { level: 'premium', amount: 400000 },
      ]
    );

    const uploaded = await request(app)
      .post(`/api/admin/contractors/${id}/photos`)
      .set('Cookie', admin.cookies)
      .field('kind', 'portfolio')
      .field('caption', 'Approved site')
      .attach('photo', tinyPng, 'site.png');
    assert.equal(uploaded.status, 201, uploaded.body.error);
    await approve('photo', uploaded.body.photo.id, admin);

    const response = await list();
    assert.equal(response.status, 200);
    const contractor = response.body.contractors[0];
    assert.equal(contractor.businessName, 'Preview Works');
    assert.ok(Array.isArray(contractor.packages));
    assert.ok(contractor.packages.length > 0);
    assert.ok(contractor.packages.length <= 3);
    assert.ok(contractor.packages.every((pkg) => pkg.storagePath === undefined));
    assert.equal(contractor.photos.length, 1);
    assert.match(contractor.photos[0].url, /^\/uploads\/[a-f0-9-]+\.webp$/);

    const raw = JSON.stringify(response.body);
    assert.equal(raw.includes('storagePath'), false);
    assert.equal(raw.includes('uploadedById'), false);
    assert.equal(raw.includes('approvalStatus'), false);
  });

  test('never returns private contractor fields from a filtered directory or detail route', async () => {
    const admin = await createAdmin();
    const id = await createPublicContractor(admin, {
      businessName: 'Private Check Works',
      phone: '9876543210',
      upiId: 'private@upi',
      udyamNumber: 'UDYAM-PRIVATE-1',
      references: ['Private Reference'],
      adminNotes: 'Private admin note',
    });

    const responses = await Promise.all([
      list('?q=private'),
      list('?area=Test%20Area'),
      request(app).get(`/api/public/contractors/${id}`),
    ]);

    for (const response of responses) {
      assert.equal(response.status, 200);
      const raw = JSON.stringify(response.body);
      const contractor = response.body.contractor || response.body.contractors[0];
      for (const field of CONTRACTOR_PRIVATE_FIELDS) {
        assert.equal(Object.hasOwn(contractor, field), false, `${field} leaked`);
      }
      assert.equal(raw.includes('9876543210'), false);
      assert.equal(raw.includes('private@upi'), false);
      assert.equal(raw.includes('UDYAM-PRIVATE-1'), false);
      assert.equal(raw.includes('Private Reference'), false);
      assert.equal(raw.includes('Private admin note'), false);
    }
  });

  test('filters read the approved snapshot, not a pending edit', async () => {
    const admin = await createAdmin();
    const id = await createPublicContractor(
      admin,
      {
        businessName: 'Approved Name',
        areasServed: ['Approved Area'],
        specialities: ['Approved Skill'],
      },
      [{ level: 'standard' }]
    );

    const edit = await request(app)
      .put(`/api/admin/contractors/${id}`)
      .set('Cookie', admin.cookies)
      .send({
        businessName: 'Pending Name',
        areasServed: ['Pending Area'],
        specialities: ['Pending Skill'],
      });
    assert.equal(edit.status, 200, edit.body.error);
    assert.equal(edit.body.contractor.approvalStatus, 'pending');

    const pendingPackage = await request(app)
      .post('/api/admin/packages')
      .set('Cookie', admin.cookies)
      .send(packageInput(id, { level: 'premium' }));
    assert.equal(pendingPackage.status, 201);

    for (const query of ['?q=Pending', '?area=Pending%20Area', '?speciality=Pending%20Skill', '?packageLevel=premium']) {
      const response = await list(query);
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.contractors, [], `${query} must not expose a pending edit`);
    }

    for (const query of ['?q=Approved', '?area=Approved%20Area', '?speciality=Approved%20Skill', '?packageLevel=standard']) {
      const response = await list(query);
      assert.equal(response.status, 200);
      assert.deepEqual(
        response.body.contractors.map((item) => item.businessName),
        ['Approved Name'],
        `${query} must match the approved snapshot`
      );
    }
  });

  test('rejects invalid filters and page sizes', async () => {
    const invalidLevel = await list('?packageLevel=gold');
    assert.equal(invalidLevel.status, 400);

    const invalidVerification = await list('?verificationLevel=0');
    assert.equal(invalidVerification.status, 400);

    const invalidPageSize = await list('?pageSize=0');
    assert.equal(invalidPageSize.status, 400);
  });
});
