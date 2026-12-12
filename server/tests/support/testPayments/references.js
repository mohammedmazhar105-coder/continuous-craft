// Deterministic reference written on the one homeowner_funding ledger row for a
// test-provider payment. It is the durable, database-backed dedupe key: the
// funding row already has a unique partial index per milestone, and the order
// and payment ids inside this reference let a replayed webhook prove it refers
// to the same money movement instead of a second one.
const PREFIX = 'testpay:v1;';

export function testFundingReference({ orderId, paymentId, eventId }) {
  return `${PREFIX}order=${orderId};payment=${paymentId};event=${eventId}`;
}

export function parseTestFundingReference(reference) {
  if (typeof reference !== 'string' || !reference.startsWith(PREFIX)) return null;
  const fields = {};
  for (const part of reference.slice(PREFIX.length).split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) return null;
    fields[part.slice(0, index)] = part.slice(index + 1);
  }
  if (!fields.order || !fields.payment || !fields.event) return null;
  return { orderId: fields.order, paymentId: fields.payment, eventId: fields.event };
}
