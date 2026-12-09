import { PAYMENT_WORDING } from '../../../shared/paymentWording.js';

function esc(s = '') {
  return String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export function agreementPdfBuffer(agreement) {
  const lines = [
    'Continuous Craft - Agreement Record',
    '',
    `Agreement ID: ${agreement.id}`,
    `Version: ${agreement.version}`,
    `Status: ${agreement.status}`,
    `Agreed amount (INR): ${agreement.agreedAmount ?? ''}`,
    `Timeline: ${agreement.timeline || ''}`,
    '',
    'Scope snapshot',
    `Included: ${(agreement.scopeSnapshot?.includedWork || []).join(', ') || '-'}`,
    `Excluded: ${(agreement.scopeSnapshot?.excludedWork || []).join(', ') || (agreement.exclusions || []).join(', ') || '-'}`,
    '',
    'Payment terms',
    `${PAYMENT_WORDING.paidToCraft}: ${PAYMENT_WORDING.paidToCraftHelp}`,
    `${PAYMENT_WORDING.releasedToContractor}: ${PAYMENT_WORDING.releasedToContractorHelp}`,
    `${PAYMENT_WORDING.refundedToHomeowner}: ${PAYMENT_WORDING.refundedToHomeownerHelp}`,
    PAYMENT_WORDING.noAutoRelease,
    agreement.paymentTerms || '',
    '',
    'Fee disclosure (from accepted agreement snapshot)',
    `Homeowner fee rate: ${agreement.homeownerFeeRate ?? 0}`,
    `Contractor fee rate: ${agreement.contractorFeeRate ?? 0}`,
    agreement.feeTerms || '',
    '',
    'Warranty / conditions',
    `Warranty: ${agreement.warranty || '-'}`,
    `Cancellation: ${agreement.cancellationConditions || ''}`,
    `Issue resolution: ${agreement.issueResolution || ''}`,
    '',
    `Homeowner accepted at: ${agreement.homeownerAcceptedAt || '-'}`,
    `Contractor accepted at: ${agreement.contractorAcceptedAt || '-'}`,
    `Generated at: ${new Date().toISOString()}`,
  ];

  const contentLines = [];
  let y = 800;
  for (const line of lines) {
    const chunks = String(line).match(/.{1,95}/g) || [''];
    for (const chunk of chunks) {
      contentLines.push(`1 0 0 1 50 ${y} Tm (${esc(chunk)}) Tj`);
      y -= 16;
      if (y < 50) y = 50;
    }
  }
  const stream = `BT /F1 10 Tf 0 g\n${contentLines.slice(0, 45).join('\n')}\nET`;

  const o = [];
  o.push('<< /Type /Catalog /Pages 2 0 R >>');
  o.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  o.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>');
  o.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  o.push(`<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream`);

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < o.length; i++) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${i + 1} 0 obj\n${o[i]}\nendobj\n`;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${o.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${o.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return Buffer.from(pdf, 'utf8');
}