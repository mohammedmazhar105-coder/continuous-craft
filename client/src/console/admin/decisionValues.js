// Single source of truth for admin decision labels and the values accepted by
// the server schemas in validation.phase67.js. Do not send display labels.
export const VERIFICATION_DECISIONS = Object.freeze([
  { value: 'approved', label: 'Approve', requiresNotes: false },
  { value: 'rejected', label: 'Reject', requiresNotes: true },
  { value: 'info_requested', label: 'Request information', requiresNotes: true },
]);

export const ISSUE_DECISIONS = Object.freeze([
  { value: 'fix_recheck', label: 'Fix and recheck' },
  { value: 'part_payment', label: 'Part payment' },
  { value: 'cancel_stage', label: 'Cancel stage' },
]);

export const DEFAULT_VERIFICATION_DECISION = VERIFICATION_DECISIONS[0].value;
export const DEFAULT_ISSUE_DECISION = ISSUE_DECISIONS[0].value;
