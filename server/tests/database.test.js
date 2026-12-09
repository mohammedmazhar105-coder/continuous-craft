import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/db.js';
import { correctFee } from '../src/services/projectWork.js';
import { fundMilestone } from '../src/services/paymentFlow.js';
import { createAdmin, resetDb } from './helpers.js';

beforeEach(async () => {
  await resetDb();
});

async function seedMilestone() {
  const admin = await createAdmin({ email: 'admin-db@test.local' });
  const contractorUser = await prisma.user.create({
    data: {
      email: 'contractor-db@test.local',
      passwordHash: 'not-used',
      role: 'contractor',
      name: 'Database Test Contractor',
    },
  });
  const contractor = await prisma.contractorProfile.create({
    data: {
      businessName: 'Database Test Contractor',
      userId: contractorUser.id,
      status: 'active',
      approvalStatus: 'approved',
    },
  });
  const homeowner = await prisma.user.create({
    data: { email: 'homeowner-db@test.local', passwordHash: 'not-used', role: 'homeowner' },
  });
  const brief = await prisma.brief.create({
    data: { homeownerId: homeowner.id, title: 'Kitchen work', description: 'Test brief' },
  });
  const quote = await prisma.quote.create({
    data: {
      briefId: brief.id,
      contractorId: contractor.id,
      amount: 100000,
      labourCost: 40000,
      materialCost: 60000,
      scope: 'Full kitchen',
      approvalStatus: 'approved',
    },
  });
  const project = await prisma.project.create({
    data: {
      briefId: brief.id,
      quoteId: quote.id,
      contractorId: contractor.id,
      homeownerId: homeowner.id,
    },
  });
  await prisma.agreement.create({
    data: {
      briefId: brief.id,
      quoteId: quote.id,
      projectId: project.id,
      version: 1,
      homeownerId: homeowner.id,
      contractorId: contractorUser.id,
      agreedAmount: 50000,
      status: 'accepted',
      acceptedAt: new Date(),
    },
  });
  const milestone = await prisma.milestone.create({
    data: {
      projectId: project.id,
      title: 'Stage 1',
      sequence: 1,
      amount: 50000,
      status: 'approved',
    },
  });
  return { admin, contractor, contractorUser, homeowner, brief, quote, project, milestone };
}

async function recordFunding(fixture, input) {
  const result = await fundMilestone(fixture.admin.user, fixture.milestone.id, {
    amount: 50000,
    reference: input.upiRef,
    note: 'test funding',
  });
  return result;
}

describe('payment workflow', () => {
  test('admin funding records a homeowner funding ledger entry and marks milestone funded', async () => {
    const fixture = await seedMilestone();
    // make milestone awaiting_payment for new flow
    await prisma.milestone.update({ where: { id: fixture.milestone.id }, data: { status: 'awaiting_payment' } });
    const result = await recordFunding(fixture, { upiRef: 'UPI-UNIQUE-001' });

    const updated = await prisma.milestone.findUnique({ where: { id: fixture.milestone.id } });
    assert.equal(updated.status, 'funded');
    const ledger = await prisma.paymentLedgerEntry.findMany({ where: { milestoneId: fixture.milestone.id, type: 'homeowner_funding' } });
    assert.equal(ledger.length, 1);
    assert.equal(Number(ledger[0].amount), 50000);
    assert.equal(ledger[0].reference, 'UPI-UNIQUE-001');
  });

  test('duplicate funding for same milestone is rejected (no duplicate ledger entry)', async () => {
    const fixture = await seedMilestone();
    await prisma.milestone.update({ where: { id: fixture.milestone.id }, data: { status: 'awaiting_payment' } });
    await recordFunding(fixture, { upiRef: 'UPI-DUP' });

    await assert.rejects(
      fundMilestone(fixture.admin.user, fixture.milestone.id, { amount: 50000, reference: 'UPI-DUP', note: 'again' })
    );

    const ledger = await prisma.paymentLedgerEntry.findMany({ where: { milestoneId: fixture.milestone.id, type: 'homeowner_funding' } });
    assert.equal(ledger.length, 1);
  });

  test('ledger and fee records cannot be updated or deleted', async () => {
    const fixture = await seedMilestone();
    await prisma.milestone.update({ where: { id: fixture.milestone.id }, data: { status: 'awaiting_payment' } });
    await recordFunding(fixture, { upiRef: 'UPI-IMMUTABLE' });
    const ledger = await prisma.paymentLedgerEntry.findFirst({ where: { milestoneId: fixture.milestone.id, type: 'homeowner_funding' } });
    const legacyPayment = await prisma.payment.create({ data: { milestoneId: fixture.milestone.id, amount: 1000, upiRef: 'LEGACY-IMMUTABLE', status: 'received' } });
    const fee = await prisma.fee.create({ data: { paymentId: legacyPayment.id, payerRole: 'homeowner', rate: 0.05, amount: 2500, status: 'recorded' } });

    await assert.rejects(
      prisma.$executeRawUnsafe('UPDATE payment_ledger_entries SET amount = 1 WHERE id = $1', ledger.id),
      /append-only/
    );
    await assert.rejects(
      prisma.$executeRawUnsafe('DELETE FROM payment_ledger_entries WHERE id = $1', ledger.id),
      /append-only/
    );
    await assert.rejects(
      prisma.$executeRawUnsafe('UPDATE fees SET amount = 1 WHERE id = $1', fee.id),
      /append-only/
    );
    await assert.rejects(
      prisma.$executeRawUnsafe('DELETE FROM fees WHERE id = $1', fee.id),
      /append-only/
    );
  });

  test('a fee correction is a new row and leaves the original untouched', async () => {
    const fixture = await seedMilestone();
    // create a legacy fee row directly for correction test (legacy rows remain readable/correctable by admin)
    const legacyPayment = await prisma.payment.create({ data: { milestoneId: fixture.milestone.id, amount: 1000, upiRef: 'LEGACY-CORRECTION', status: 'received' } });
    const original = await prisma.fee.create({
      data: { paymentId: legacyPayment.id, payerRole: 'homeowner', rate: 0.05, amount: 2500, status: 'recorded' },
    });

    const correction = await correctFee(fixture.admin.user, original.id, {
      amount: 2000,
      reason: 'Revised fee rate',
    });

    assert.equal(correction.status, 'corrected');
    assert.equal(correction.correctsId, original.id);
    assert.equal(Number((await prisma.fee.findUnique({ where: { id: original.id } })).amount), 2500);
    assert.equal(await prisma.fee.count(), 2);
  });
});

describe('foreign keys and constraints', () => {
  test('a package cannot reference a contractor that does not exist', async () => {
    await assert.rejects(
      prisma.package.create({
        data: {
          contractorId: '00000000-0000-4000-8000-000000000000',
          name: 'Orphan',
          category: 'Kitchen',
          level: 'basic',
        },
      }),
      (error) => error.code === 'P2003'
    );
  });

  test('review ratings are constrained to 1 through 5', async () => {
    const { project, contractor, homeowner } = await seedMilestone();
    await assert.rejects(
      prisma.review.create({
        data: {
          projectId: project.id,
          contractorId: contractor.id,
          homeownerId: homeowner.id,
          rating: 9,
          comment: 'Out of range',
        },
      })
    );
  });
});
