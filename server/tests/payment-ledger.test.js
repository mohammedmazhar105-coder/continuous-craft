import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { prisma } from '../src/db.js';
import { resetDb } from './helpers.js';

beforeEach(async () => {
  await resetDb();
});

async function buildFixture({ milestoneStatus = 'awaiting_payment' } = {}) {
  const passwordHash = await bcrypt.hash('TestPassword123!', 12);
  const admin = await prisma.user.create({
    data: {
      email: 'ledger-admin@test.local',
      passwordHash,
      role: 'admin',
      status: 'active',
      name: 'Ledger Admin',
    },
  });
  const homeowner = await prisma.user.create({
    data: {
      email: 'ledger-homeowner@test.local',
      passwordHash,
      role: 'homeowner',
      status: 'active',
      name: 'Ledger Homeowner',
    },
  });
  const contractorUser = await prisma.user.create({
    data: {
      email: 'ledger-contractor@test.local',
      passwordHash,
      role: 'contractor',
      status: 'active',
      name: 'Ledger Contractor',
    },
  });
  const contractor = await prisma.contractorProfile.create({
    data: {
      userId: contractorUser.id,
      businessName: 'Ledger Interiors',
      areasServed: ['Test Area'],
      specialities: ['Modular kitchens'],
      status: 'active',
      approvalStatus: 'approved',
      verificationLevel: 1,
    },
  });
  const stamp = new Date();
  const brief = await prisma.brief.create({
    data: {
      homeownerId: homeowner.id,
      title: 'Ledger project',
      status: 'closed',
      submittedAt: stamp,
      closedAt: stamp,
    },
  });
  const scope = await prisma.briefScope.create({
    data: { briefId: brief.id, version: 1, status: 'ready', readySnapshot: { title: 'Scope' } },
  });
  const quote = await prisma.quote.create({
    data: {
      briefId: brief.id,
      contractorId: contractor.id,
      scopeVersionId: scope.id,
      amount: 150000,
      labourCost: 50000,
      materialCost: 100000,
      scope: 'Approved work',
      proposedStages: [{ name: 'Stage one', sequence: 1, amount: 150000 }],
      approvalStatus: 'approved',
      submittedAt: stamp,
      reviewedAt: stamp,
      approvedSnapshot: { amount: 150000 },
    },
  });
  const project = await prisma.project.create({
    data: {
      briefId: brief.id,
      quoteId: quote.id,
      contractorId: contractor.id,
      homeownerId: homeowner.id,
      status: 'planning',
    },
  });
  const milestone = await prisma.milestone.create({
    data: {
      projectId: project.id,
      title: 'Stage one',
      sequence: 1,
      amount: 150000,
      status: milestoneStatus,
    },
  });
  return { admin, homeowner, contractorUser, contractor, brief, quote, project, milestone };
}

function entryData(fixture, type, overrides = {}) {
  return {
    projectId: fixture.project.id,
    milestoneId: fixture.milestone.id,
    type,
    amount: 150000,
    reference: `${type}-ref`,
    note: '',
    provider: 'manual',
    recordedById: fixture.admin.id,
    ...overrides,
  };
}

describe('company-collected payment ledger', () => {
  test('stores every money event type against a milestone and reads it back in order', async () => {
    const fixture = await buildFixture();
    const types = [
      'homeowner_funding',
      'contractor_release',
      'contractor_fee',
      'homeowner_refund',
      'adjustment',
    ];
    for (const type of types) {
      await prisma.paymentLedgerEntry.create({ data: entryData(fixture, type) });
    }

    const rows = await prisma.paymentLedgerEntry.findMany({
      where: { milestoneId: fixture.milestone.id },
      orderBy: { createdAt: 'asc' },
    });
    assert.deepEqual(
      rows.map((row) => row.type),
      types
    );
    assert.equal(rows[0].provider, 'manual');
    assert.equal(rows[0].recordedById, fixture.admin.id);
    assert.equal(Number(rows[0].amount), 150000);
  });

  test('ledger rows are append-only: update and delete are rejected', async () => {
    const fixture = await buildFixture();
    const row = await prisma.paymentLedgerEntry.create({
      data: entryData(fixture, 'homeowner_funding'),
    });

    await assert.rejects(
      prisma.paymentLedgerEntry.update({ where: { id: row.id }, data: { amount: 1 } }),
      /append-only/i
    );
    await assert.rejects(
      prisma.paymentLedgerEntry.delete({ where: { id: row.id } }),
      /append-only/i
    );

    // A correcting entry is added instead of mutating history.
    const correction = await prisma.paymentLedgerEntry.create({
      data: entryData(fixture, 'adjustment', { amount: 1, note: 'Correction' }),
    });
    assert.equal(correction.note, 'Correction');
    assert.equal(
      await prisma.paymentLedgerEntry.count({ where: { milestoneId: fixture.milestone.id } }),
      2
    );
  });

  test('only one funding, release, fee and refund is allowed per milestone', async () => {
    const fixture = await buildFixture();
    for (const type of [
      'homeowner_funding',
      'contractor_release',
      'contractor_fee',
      'homeowner_refund',
    ]) {
      await prisma.paymentLedgerEntry.create({ data: entryData(fixture, type) });
      await assert.rejects(
        prisma.paymentLedgerEntry.create({
          data: entryData(fixture, type, { reference: `second-${type}` }),
        }),
        /unique|constraint/i
      );
    }

    // Adjustments are repeatable, and other milestones keep their own events.
    await prisma.paymentLedgerEntry.create({ data: entryData(fixture, 'adjustment') });
    await prisma.paymentLedgerEntry.create({ data: entryData(fixture, 'adjustment') });

    const other = await prisma.milestone.create({
      data: {
        projectId: fixture.project.id,
        title: 'Stage two',
        sequence: 2,
        amount: 100000,
        status: 'awaiting_payment',
      },
    });
    await prisma.paymentLedgerEntry.create({
      data: entryData(fixture, 'homeowner_funding', {
        milestoneId: other.id,
        amount: 100000,
      }),
    });
    assert.equal(
      await prisma.paymentLedgerEntry.count({ where: { type: 'homeowner_funding' } }),
      2
    );
  });

  test('legacy milestones and direct-UPI payments stay readable', async () => {
    const fixture = await buildFixture({ milestoneStatus: 'paid' });
    const legacy = await prisma.payment.create({
      data: {
        milestoneId: fixture.milestone.id,
        amount: 150000,
        upiRef: 'legacy-upi-ref',
        status: 'received',
        paidAt: new Date(),
      },
    });

    const read = await prisma.milestone.findUnique({
      where: { id: fixture.milestone.id },
      include: { payments: true },
    });
    assert.equal(read.status, 'paid');
    assert.equal(read.payments.length, 1);
    assert.equal(read.payments[0].id, legacy.id);
    assert.equal(read.payments[0].upiRef, 'legacy-upi-ref');

    const legacyStatuses = await prisma.milestone.groupBy({
      by: ['status'],
      _count: { _all: true },
    });
    assert.deepEqual(
      legacyStatuses.map((row) => row.status),
      ['paid']
    );
  });

  test('ledger rows require a known project, milestone and recorder', async () => {
    const fixture = await buildFixture();
    await assert.rejects(
      prisma.paymentLedgerEntry.create({
        data: entryData(fixture, 'homeowner_funding', { projectId: crypto.randomUUID() }),
      }),
      /foreign key|constraint/i
    );
    await assert.rejects(
      prisma.paymentLedgerEntry.create({
        data: entryData(fixture, 'homeowner_funding', { recordedById: crypto.randomUUID() }),
      }),
      /foreign key|constraint/i
    );
  });
});
