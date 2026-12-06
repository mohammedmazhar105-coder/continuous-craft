import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import {
  EMAIL_ERROR,
  PHONE_ERROR,
  PINCODE_ERROR,
  UDYAM_ERROR,
  UPI_ERROR,
  normalizeIndianMobile,
  validateEmail,
  validateIndianMobile,
  validatePincode,
  validateUdyamNumber,
  validateUpiId,
} from '../../shared/validation.js';
import {
  approve,
  contractorInput,
  createAdmin,
  createHomeowner,
  resetDb,
} from './helpers.js';

const password = 'TestPassword123!';
const future = (days) => new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

function briefInput(overrides = {}) {
  return {
    homeownerName: 'Validation Homeowner',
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

function phoneDetails(response) {
  return response.body?.details?.fieldErrors?.phone?.[0];
}

async function approvedContractorFixture() {
  const admin = await createAdmin({ email: 'phone-admin@test.local' });
  const created = await request(app)
    .post('/api/admin/contractors')
    .set('Cookie', admin.cookies)
    .send(contractorInput({ businessName: 'Privacy Interiors' }));
  assert.equal(created.status, 201, created.body?.error);
  await approve('contractor', created.body.contractor.id, admin);
  return { admin, contractor: created.body.contractor };
}

describe('shared Indian mobile validation', () => {
  const supportedFormats = [
    '9876543210',
    '+91 98765 43210',
    '+91-98765-43210',
    '91-98765-43210',
    '91 98765 43210',
    '098765 43210',
    '0 (98765) 43210',
    '(98765) 43210',
  ];

  for (const input of supportedFormats) {
    test(`normalises ${input} to 10 digits`, () => {
      assert.equal(normalizeIndianMobile(input), '9876543210');
      assert.equal(validateIndianMobile(input), '');
    });
  }

  test('rejects numbers that are too short', () => {
    assert.equal(normalizeIndianMobile('987654321'), null);
    assert.equal(validateIndianMobile('987654321'), PHONE_ERROR);
  });

  test('rejects numbers that are too long', () => {
    assert.equal(normalizeIndianMobile('98765432100'), null);
    assert.equal(validateIndianMobile('98765432100'), PHONE_ERROR);
  });

  for (const firstDigit of ['0', '1', '2', '3', '4', '5']) {
    test(`rejects a normalised number starting with ${firstDigit}`, () => {
      const value = `${firstDigit}123456789`;
      assert.equal(normalizeIndianMobile(value), null);
      assert.equal(validateIndianMobile(value), PHONE_ERROR);
    });
  }

  test('rejects letters and unsupported characters', () => {
    for (const value of ['98765abcde', 'abcde12345', '+1 9876543210', '98765_43210']) {
      assert.equal(normalizeIndianMobile(value), null);
      assert.equal(validateIndianMobile(value), PHONE_ERROR);
    }
  });

  test('empty is an error when required and allowed when optional', () => {
    assert.equal(validateIndianMobile(''), PHONE_ERROR);
    assert.equal(validateIndianMobile('   '), PHONE_ERROR);
    assert.equal(validateIndianMobile(undefined), PHONE_ERROR);
    assert.equal(validateIndianMobile('', { required: false }), '');
    assert.equal(validateIndianMobile(undefined, { required: false }), '');
  });
});

describe('shared UPI, Udyam, PIN code and email validation', () => {
  test('accepts loose name@bank UPI IDs and rejects malformed values', () => {
    for (const value of ['name@bank', 'first.last-1@okhdfcbank', 'shop_01@upi']) {
      assert.equal(validateUpiId(value), '');
    }
    for (const value of ['namebank', '@bank', 'name@', 'name@@bank', 'name @bank']) {
      assert.equal(validateUpiId(value), UPI_ERROR);
    }
    assert.equal(validateUpiId('', { required: false }), '');
    assert.equal(validateUpiId(''), UPI_ERROR);
  });

  test('accepts loose Udyam numbers only when they look like Udyam IDs', () => {
    for (const value of ['UDYAM-KR-03-0012345', 'UDYAM-TEST', 'udyam-mh-01-0000001']) {
      assert.equal(validateUdyamNumber(value), '');
    }
    for (const value of ['UDYAM', '12345', 'UDYAM-', 'UDYAM TEST']) {
      assert.equal(validateUdyamNumber(value), UDYAM_ERROR);
    }
    assert.equal(validateUdyamNumber('', { required: false }), '');
    assert.equal(validateUdyamNumber(''), '');
    assert.equal(validateUdyamNumber('', { required: true }), UDYAM_ERROR);
  });

  test('accepts six-digit PIN codes and rejects other values', () => {
    assert.equal(validatePincode('560001'), '');
    assert.equal(validatePincode('110001'), '');
    for (const value of ['56001', '5600011', '012345', 'abcdef', '']) {
      assert.equal(validatePincode(value), PINCODE_ERROR);
    }
    assert.equal(validatePincode('', { required: false }), '');
  });

  test('accepts normal email addresses and rejects malformed values', () => {
    for (const value of ['asha@example.com', 'a@b.co', 'first.last+tag@sub.example.in']) {
      assert.equal(validateEmail(value), '');
    }
    for (const value of ['asha@example', 'a b@c.com', '@example.com', 'asha@', '']) {
      assert.equal(validateEmail(value), EMAIL_ERROR);
    }
    assert.equal(validateEmail('', { required: false }), '');
  });
});

describe('server phone validation and normalisation', () => {
  beforeEach(async () => {
    await resetDb();
  });

  test('registration normalises a supported format before storing', async () => {
    const response = await request(app).post('/api/auth/register').send({
      name: 'Phone Owner',
      email: 'normalised-phone@test.local',
      password,
      phone: '+91 90000 00009',
    });
    assert.equal(response.status, 201, response.body?.error);

    const stored = await prisma.user.findUnique({ where: { email: 'normalised-phone@test.local' } });
    assert.equal(stored.phone, '9000000009');

    const me = await request(app)
      .get('/api/auth/me')
      .set('Cookie', response.headers['set-cookie']);
    assert.equal(me.status, 200);
    assert.equal(me.body.phone, '9000000009');
  });

  test('registration rejects invalid and empty phone numbers', async () => {
    const invalid = await request(app).post('/api/auth/register').send({
      name: 'Bad Phone',
      email: 'bad-phone@test.local',
      password,
      phone: '12345',
    });
    assert.equal(invalid.status, 400);
    assert.equal(phoneDetails(invalid), PHONE_ERROR);

    const empty = await request(app).post('/api/auth/register').send({
      name: 'Empty Phone',
      email: 'empty-phone@test.local',
      password,
      phone: '',
    });
    assert.equal(empty.status, 400);
    assert.equal(phoneDetails(empty), PHONE_ERROR);
  });

  test('briefs normalise valid numbers and reject invalid ones', async () => {
    const homeowner = await createHomeowner({ email: 'brief-phone@test.local' });

    const invalid = await request(app)
      .post('/api/homeowner/briefs')
      .set('Cookie', homeowner.cookies)
      .send(briefInput({ phone: '5123456789' }));
    assert.equal(invalid.status, 400);
    assert.equal(phoneDetails(invalid), PHONE_ERROR);

    const valid = await request(app)
      .post('/api/homeowner/briefs')
      .set('Cookie', homeowner.cookies)
      .send(briefInput({ phone: '0 (98765) 43210' }));
    assert.equal(valid.status, 201, valid.body?.error);
    assert.equal(valid.body.brief.phone, '9876543210');

    const stored = await prisma.brief.findUnique({ where: { id: valid.body.brief.id } });
    assert.equal(stored.phone, '9876543210');
  });

  test('admin-created contractors normalise valid values and reject malformed values', async () => {
    const admin = await createAdmin({ email: 'contractor-phone-admin@test.local' });

    for (const overrides of [
      { phone: '12345' },
      { upiId: 'not-a-upi' },
      { udyamNumber: '12345' },
    ]) {
      const response = await request(app)
        .post('/api/admin/contractors')
        .set('Cookie', admin.cookies)
        .send(contractorInput(overrides));
      assert.equal(response.status, 400, `${JSON.stringify(overrides)} should be rejected`);
    }

    const created = await request(app)
      .post('/api/admin/contractors')
      .set('Cookie', admin.cookies)
      .send(
        contractorInput({
          businessName: 'Normalised Contractors',
          phone: '+91 (90000) 00009',
          upiId: 'first.last-1@okhdfcbank',
          udyamNumber: 'UDYAM-KR-03-0012345',
        })
      );
    assert.equal(created.status, 201, created.body?.error);
    assert.equal(created.body.contractor.phone, '9000000009');
    assert.equal(created.body.contractor.upiId, 'first.last-1@okhdfcbank');
    assert.equal(created.body.contractor.udyamNumber, 'UDYAM-KR-03-0012345');
  });

  test('contractor profile updates use the same phone rule', async () => {
    const admin = await createAdmin({ email: 'self-phone-admin@test.local' });
    const created = await request(app)
      .post('/api/admin/contractors')
      .set('Cookie', admin.cookies)
      .send(contractorInput({ businessName: 'Self Phone Contractors' }));
    assert.equal(created.status, 201, created.body?.error);
    const contractor = created.body.contractor;
    await approve('contractor', contractor.id, admin);

    const loginUser = await request(app)
      .post('/api/admin/contractor-users')
      .set('Cookie', admin.cookies)
      .send({ contractorId: contractor.id, email: 'self-phone@test.local', password, name: 'Self Phone' });
    assert.equal(loginUser.status, 201, loginUser.body?.error);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'self-phone@test.local', password });
    assert.equal(login.status, 200, login.body?.error);

    const invalid = await request(app)
      .put('/api/contractor/profile')
      .set('Cookie', login.headers['set-cookie'])
      .send({
        businessName: 'Self Phone Contractors',
        areasServed: ['Test Area'],
        specialities: ['Modular kitchens'],
        yearsWorking: 4,
        teamSize: 6,
        phone: '98765abcde',
        upiId: 'test@upi',
        udyamNumber: 'UDYAM-TEST',
        references: [],
        saveAsDraft: true,
      });
    assert.equal(invalid.status, 400);
    assert.equal(phoneDetails(invalid), PHONE_ERROR);

    const valid = await request(app)
      .put('/api/contractor/profile')
      .set('Cookie', login.headers['set-cookie'])
      .send({
        businessName: 'Self Phone Contractors',
        areasServed: ['Test Area'],
        specialities: ['Modular kitchens'],
        yearsWorking: 4,
        teamSize: 6,
        phone: '91-90000-00009',
        upiId: 'test@upi',
        udyamNumber: 'UDYAM-TEST',
        references: [],
        saveAsDraft: true,
      });
    assert.equal(valid.status, 200, valid.body?.error);
    assert.equal(valid.body.contractor.phone, '9000000009');
  });

  test('empty optional contractor phone, UPI and Udyam values are accepted', async () => {
    const admin = await createAdmin({ email: 'optional-admin@test.local' });
    const response = await request(app)
      .post('/api/admin/contractors')
      .set('Cookie', admin.cookies)
      .send(contractorInput({ phone: '', upiId: '', udyamNumber: '' }));
    assert.equal(response.status, 201, response.body?.error);
    assert.equal(response.body.contractor.phone, '');
    assert.equal(response.body.contractor.upiId, '');
    assert.equal(response.body.contractor.udyamNumber, '');
  });

  test('public contractor responses never expose phone, UPI or Udyam values', async () => {
    const { contractor } = await approvedContractorFixture();

    const list = await request(app).get('/api/public/contractors');
    assert.equal(list.status, 200);
    const detail = await request(app).get(`/api/public/contractors/${contractor.id}`);
    assert.equal(detail.status, 200);

    for (const payload of [list.body, detail.body]) {
      const serialised = JSON.stringify(payload);
      assert.equal(serialised.includes('9000000000'), false);
      assert.equal(serialised.includes('test@upi'), false);
      assert.equal(serialised.includes('UDYAM-TEST'), false);
      assert.equal(serialised.includes('adminNotes'), false);
    }
  });
});
