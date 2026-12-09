import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { resetLoginThrottle } from '../src/middleware/security.js';

export async function resetDb() {
  await resetLoginThrottle();
  // Append-only triggers must be lifted only for test teardown. Production
  // code can never disable them.
  const immutable = [
    'fees',
    'payments',
    'payment_ledger_entries',
    'agreements',
    'audit_logs',
    'status_history',
  ];
  for (const table of immutable) {
    await prisma.$executeRawUnsafe(`ALTER TABLE "${table}" DISABLE TRIGGER ALL`);
  }
  try {
    await prisma.auditLog.deleteMany();
    await prisma.statusHistory.deleteMany();
    await prisma.message.deleteMany();
    await prisma.messageThread.deleteMany();
    await prisma.notification.deleteMany();
    await prisma.savedContractor.deleteMany();
    await prisma.verificationReview.deleteMany();
    await prisma.platformSetting.deleteMany();
    await prisma.authSession.deleteMany();
    await prisma.loginThrottle.deleteMany();
    await prisma.paymentConfirmation.deleteMany();
    await prisma.issue.deleteMany();
    await prisma.review.deleteMany();
    await prisma.fee.deleteMany();
    await prisma.payment.deleteMany();
    await prisma.paymentLedgerEntry.deleteMany();
    await prisma.milestone.deleteMany();
    await prisma.agreement.deleteMany();
    await prisma.quoteClarification.deleteMany();
    await prisma.quoteVersion.deleteMany();
    await prisma.project.deleteMany();
    await prisma.quote.deleteMany();
    await prisma.briefPhoto.deleteMany();
    await prisma.briefInvitation.deleteMany();
    await prisma.briefScope.deleteMany();
    await prisma.portfolioItem.deleteMany();
    await prisma.package.deleteMany();
    await prisma.contractorProfile.deleteMany();
    await prisma.brief.deleteMany();
    await prisma.user.deleteMany();
  } finally {
    for (const table of immutable) {
      await prisma.$executeRawUnsafe(`ALTER TABLE "${table}" ENABLE TRIGGER ALL`);
    }
  }
}

export async function createAdmin({ email = 'admin@test.local', password = 'TestPassword123!' } = {}) {
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await bcrypt.hash(password, 12),
      role: 'admin',
      status: 'active',
      name: 'Test Admin',
    },
  });
  const response = await request(app).post('/api/auth/login').send({ email, password });
  assert.equal(response.status, 200);
  return { user, cookies: response.headers['set-cookie'] };
}

export async function createHomeowner({ email = 'homeowner@test.local', password = 'TestPassword123!', name = 'Test Homeowner' } = {}) {
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await bcrypt.hash(password, 12),
      role: 'homeowner',
      status: 'active',
      name,
    },
  });
  const response = await request(app).post('/api/auth/login').send({ email, password });
  assert.equal(response.status, 200, response.body.error);
  return { user, cookies: response.headers['set-cookie'] };
}

// Hardened auth requires a persisted session jti. Use the real login route so
// helper cookies match production-issued tokens and session rows.
export async function cookiesFor(role, email = `${role}@test.local`) {
  const password = 'TestPassword123!';
  await prisma.user.upsert({
    where: { email },
    create: {
      email,
      passwordHash: await bcrypt.hash(password, 12),
      role,
      status: 'active',
      name: `${role} test account`,
    },
    update: { role, status: 'active', passwordHash: await bcrypt.hash(password, 12) },
  });
  const response = await request(app).post('/api/auth/login').send({ email, password });
  assert.equal(response.status, 200, response.body.error);
  return response.headers['set-cookie'];
}

export const contractorInput = (overrides = {}) => ({
  businessName: 'Test Interior Works',
  areasServed: ['Test Area'],
  specialities: ['Modular kitchens'],
  yearsWorking: 4,
  teamSize: 6,
  verificationLevel: 1,
  status: 'active',
  phone: '9000000000',
  upiId: 'test@upi',
  udyamNumber: 'UDYAM-TEST',
  references: ['Reference A'],
  adminNotes: 'Internal note',
  ...overrides,
});

export const packageInput = (contractor, overrides = {}) => ({
  contractor,
  name: 'Kitchen package',
  category: 'Kitchen',
  level: 'standard',
  materials: ['Plywood', 'Laminate'],
  exclusions: [],
  warranty: '',
  priceBasis: '',
  amount: 150000,
  ...overrides,
});

export const tinyPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

export async function approve(type, id, admin) {
  const response = await request(app)
    .post(`/api/admin/approvals/${type}/${id}`)
    .set('Cookie', admin.cookies)
    .send({ decision: 'approve', reason: '' });
  assert.equal(response.status, 200, response.body.error);
  return response.body.item;
}
