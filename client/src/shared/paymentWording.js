export const PAYMENT_WORDING = {
  paidToCraft: 'Paid to Continuous Craft',
  paidToCraftHelp: 'The homeowner pays Continuous Craft for this milestone. Continuous Craft records the receipt before work starts.',
  releasedToContractor: 'Released to contractor',
  releasedToContractorHelp: 'After approval, Continuous Craft releases the milestone amount to the contractor minus the recorded contractor fee.',
  refundedToHomeowner: 'Refunded to homeowner',
  refundedToHomeownerHelp: 'When money is returned, Continuous Craft records the refund to the homeowner.',
  noAutoRelease: 'Nothing is released or refunded automatically.',
  awaitingFundingStatus: 'Awaiting payment to Continuous Craft',
  fundedStatus: 'Paid to Continuous Craft',
  approvedStatus: 'Approved for release',
  staffReviewStatus: 'Needs staff review',
  disputedStatus: 'Disputed / frozen',
  whatToPayNow: 'Pay this milestone amount to Continuous Craft before work starts.',
  noFurtherPayment: 'Paid to Continuous Craft is recorded. No further homeowner payment is due for this milestone.',
  legacyMilestone: 'Legacy milestone record (created before company-collected funding).',
  noPaymentAction: 'No payment action needed now.',
  proofAvailable: 'Proof files are available for review below.',
  noProof: 'No proof uploaded yet.',
  waitingRelease: 'Approved. Waiting for admin to record release.',
  releaseHeld: 'Release held while an issue is open.',
  notReleased: 'Not released yet.',
  contractorNetAfterFee: 'Net amount after fee',
  waitingForFunding: 'Waiting for payment to Continuous Craft',
};

export function milestoneStatusLabel(status) {
  const map = {
    awaiting_payment: PAYMENT_WORDING.awaitingFundingStatus,
    funded: PAYMENT_WORDING.fundedStatus,
    in_progress: 'In progress',
    completed_pending_approval: 'Completed, awaiting homeowner approval',
    needs_staff_review: PAYMENT_WORDING.staffReviewStatus,
    disputed: PAYMENT_WORDING.disputedStatus,
    approved: PAYMENT_WORDING.approvedStatus,
    released: PAYMENT_WORDING.releasedToContractor,
    refunded: PAYMENT_WORDING.refundedToHomeowner,
    partially_settled: 'Partially settled',
    pending: 'Pending (legacy)',
    submitted: 'Submitted (legacy)',
    paid: 'Paid (legacy record)',
  };
  return map[status] || String(status || '').replaceAll('_', ' ');
}