// Shared payment-flow constants.
//
// The 3-day approval window is a business rule, not a display preference. It is
// deliberately separate from the display-only `approvalWindowDays` platform
// setting used for quote review.

export const MILESTONE_APPROVAL_WINDOW_DAYS = 3;

export const MILESTONE_APPROVAL_WINDOW_MS =
  MILESTONE_APPROVAL_WINDOW_DAYS * 24 * 60 * 60 * 1000;

// Terminal milestone states: no further funding, approval or money movement.
export const TERMINAL_MILESTONE_STATUSES = [
  'released',
  'refunded',
  'partially_settled',
  'paid',
];

// States in which an open issue must block release/settlement.
export const MONEY_FROZEN_STATUSES = [
  'disputed',
  'needs_staff_review',
];

export function approvalDeadline(completionSubmittedAt) {
  if (!completionSubmittedAt) return null;
  const time = new Date(completionSubmittedAt).getTime();
  if (Number.isNaN(time)) return null;
  return new Date(time + MILESTONE_APPROVAL_WINDOW_MS);
}
