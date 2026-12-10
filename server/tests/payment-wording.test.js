import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('payment wording has a single canonical source', async () => {
  const shared = await import('../../shared/paymentWording.js');
  const client = await import('../../client/src/shared/paymentWording.js');
  assert.equal(shared.PAYMENT_WORDING, client.PAYMENT_WORDING);
  assert.equal(shared.milestoneStatusLabel, client.milestoneStatusLabel);

  const clientSource = fs.readFileSync(new URL('../../client/src/shared/paymentWording.js', import.meta.url), 'utf8');
  assert.match(clientSource, /export \{ PAYMENT_WORDING, milestoneStatusLabel \} from '\.\.\/\.\.\/\.\.\/shared\/paymentWording\.js';/);
  assert.ok(shared.PAYMENT_WORDING.publicPayStepTitle);
  assert.ok(shared.PAYMENT_WORDING.releaseHeld);
});
