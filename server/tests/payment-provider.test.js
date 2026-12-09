import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/db.js';
import { resetDb } from './helpers.js';
import { getPaymentProvider, MANUAL_PROVIDER_ID } from '../src/services/paymentProvider.js';
import { paymentFixture } from './paymentFixtures.js';

beforeEach(async () => {
  await resetDb();
});

function call(provider, method, fixture, input) {
  return prisma.$transaction((tx) =>
    provider[method](tx, {
      actor: fixture.admin.user,
      projectId: fixture.project.id,
      milestoneId: fixture.milestones[0].id,
      ...input,
    })
  );
}

describe('manual payment provider', () => {
  test('is the only registered provider and fails closed for unknown ids', () => {
    const provider = getPaymentProvider();
    assert.equal(provider.id, MANUAL_PROVIDER_ID);
    assert.equal(getPaymentProvider('manual').id, 'manual');
    assert.throws(() => getPaymentProvider('razorpay'), (error) => {
      assert.equal(error.status, 400);
      assert.match(error.message, /not available/i);
      return true;
    });
  });

  test('records each money direction as an append-only ledger entry with an audit trail', async () => {
    const fixture = await paymentFixture();
    const provider = getPaymentProvider();
    const expected = {
      recordFunding: 'homeowner_funding',
      recordRelease: 'contractor_release',
      recordFee: 'contractor_fee',
      recordRefund: 'homeowner_refund',
      recordAdjustment: 'adjustment',
    };
    for (const [method, type] of Object.entries(expected)) {
      const row = await call(provider, method, fixture, {
        amount: 12.345,
        reference: '  REF-1  ',
        note: '  note  ',
      });
      assert.equal(row.type, type);
      assert.equal(row.provider, 'manual');
      assert.equal(row.recordedById, fixture.admin.user.id);
      assert.equal(row.reference, 'REF-1');
      assert.equal(row.note, 'note');
      assert.equal(Number(row.amount), 12.35);
      const audit = await prisma.auditLog.findFirst({
        where: { targetType: 'payment_ledger_entry', targetId: row.id },
      });
      assert.ok(audit, `audit missing for ${method}`);
      assert.equal(audit.actorId, fixture.admin.user.id);
    }
  });

  test('rejects non-positive amounts without writing a row', async () => {
    const fixture = await paymentFixture();
    const provider = getPaymentProvider();
    for (const amount of [0, -1, Number.NaN]) {
      await assert.rejects(
        call(provider, 'recordFunding', fixture, { amount, reference: 'REF' }),
        (error) => {
          assert.equal(error.status, 400);
          return true;
        }
      );
    }
    assert.equal(await prisma.paymentLedgerEntry.count(), 0);
  });

  test('project-level adjustments may omit the milestone', async () => {
    const fixture = await paymentFixture();
    const row = await prisma.$transaction((tx) =>
      getPaymentProvider().recordAdjustment(tx, {
        actor: fixture.admin.user,
        projectId: fixture.project.id,
        amount: 5,
        reference: 'ADJ-1',
        note: 'Rounding',
      })
    );
    assert.equal(row.milestoneId, null);
    assert.equal(row.type, 'adjustment');
  });
});
