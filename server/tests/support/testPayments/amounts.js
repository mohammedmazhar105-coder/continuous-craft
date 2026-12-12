import { fail } from '../../../src/services/workflow.js';

const PAISE_PATTERN = /^(\d+)(?:\.(\d{1,2}))?$/;

export function moneyToPaise(value) {
  const text = String(value ?? '').trim();
  const match = PAISE_PATTERN.exec(text);
  if (!match) fail('Invalid money amount', 400);
  const whole = BigInt(match[1]);
  const fraction = BigInt((match[2] || '').padEnd(2, '0'));
  const paise = whole * 100n + fraction;
  if (paise > BigInt(Number.MAX_SAFE_INTEGER)) fail('Money amount is too large', 400);
  return Number(paise);
}

export function paiseToMoney(paise) {
  if (!Number.isSafeInteger(paise) || paise < 0) fail('Invalid paise amount', 400);
  return paise / 100;
}

export function assertPaiseMatch(actualPaise, expectedPaise, message = 'Amount must match exactly') {
  if (!Number.isSafeInteger(actualPaise) || actualPaise !== expectedPaise) {
    fail(message, 400);
  }
  return actualPaise;
}
