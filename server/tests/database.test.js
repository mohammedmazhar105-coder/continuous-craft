import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/db.js';
import { correctFee, recordStagePayment } from '../src/services/payments.js';
import { createAdmin, resetDb } from './helpers.js';

beforeEach(async () => {
  await resetDb();
});

async function seedMilestone() {
  const admin = await createAdmin({ email: 'admin-db@test.local' });
  const contractor = await prisma.contractorProfile.create({
    data: { businessName: 'Database Test Contractor' },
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
  const milestone = await prisma.milestone.create({
    data: { projectId: project.id, title: 'Stage 1', sequence: 1, amount: 50000 },
  });
  return { admin, contractor, homeowner, brief, quote, project, milestone };
}

describe('payment workflow', () => {
  test('marking a stage paid creates the payment and both fee entries atomically', async () => {
    const { milestone } = await seedMilestone();

    const payment = await recordStagePayment({
      milestoneId: milestone.id,
      amount: 50000,
      upiRef: 'UPI-UNIQUE-001',
    });

    assert.equal(payment.status, 'received');
    assert.equal(payment.fees.length, 2);
    assert.deepEqual(
      payment.fees.map((fee) => fee.payerRole).sort(),
      ['contractor', 'homeowner']
    );
    assert.equal(Number(payment.fees.find((fee) => fee.payerRole === 'homeowner').amount), 2500);
    assert.equal(Number(payment.fees.find((fee) => fee.payerRole === 'contractor').amount), 5000);

    const updated = await prisma.milestone.findUnique({ where: { id: milestone.id } });
    assert.equal(updated.status, 'paid');
    assert.notEqual(payment.status, updated.status, 'payment status must remain separate from milestone status');
  });

  test('a duplicate UPI reference is rejected and rolls back the milestone change', async () => {
    const { milestone } = await seedMilestone();
    await recordStagePayment({ milestoneId: milestone.id, amount: 50000, upiRef: 'UPI-DUP' });

    const otherMilestone = await prisma.milestone.create({
      data: { projectId: milestone.projectId, title: 'Stage 2', sequence: 2, amount: 50000 },
    });

    await assert.rejects(
      recordStagePayment({ milestoneId: otherMilestone.id, amount: 50000, upiRef: 'UPI-DUP' }),
      (error) => error.code === 'P2002'
    );

    const unchanged = await prisma.milestone.findUnique({ where: { id: otherMilestone.id } });
    assert.equal(unchanged.status, 'pending');
    assert.equal(await prisma.payment.count(), 1);
    assert.equal(await prisma.fee.count(), 2);
  });

  test('payment and fee records cannot be updated or deleted', async () => {
    const { milestone } = await seedMilestone();
    const payment = await recordStagePayment({
      milestoneId: milestone.id,
      amount: 50000,
      upiRef: 'UPI-IMMUTABLE',
    });
    const fee = payment.fees[0];

    await assert.rejects(
      prisma.$executeRawUnsafe('UPDATE payments SET amount = 1 WHERE id = $1', payment.id),
      /append-only/
    );
    await assert.rejects(
      prisma.$executeRawUnsafe('DELETE FROM payments WHERE id = $1', payment.id),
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
    const { admin, milestone } = await seedMilestone();
    const payment = await recordStagePayment({
      milestoneId: milestone.id,
      amount: 50000,
      upiRef: 'UPI-CORRECTION',
    });
    const original = payment.fees.find((fee) => fee.payerRole === 'homeowner');

    const correction = await correctFee(original.id, {
      amount: 2000,
      reason: 'Revised fee rate',
      actor: admin.user,
    });

    assert.equal(correction.status, 'corrected');
    assert.equal(correction.correctsId, original.id);
    assert.equal(Number((await prisma.fee.findUnique({ where: { id: original.id } })).amount), 2500);
    assert.equal(await prisma.fee.count(), 3);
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
