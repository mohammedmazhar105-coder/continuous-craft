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

  // Wrap text and paginate so long agreements keep every line (including the
  // acceptance timestamps and generated-at line at the end).
  const contentLines = [];
  for (const line of lines) {
    const chunks = String(line).match(/.{1,95}/g) || [''];
    for (const chunk of chunks) contentLines.push(chunk);
  }
  const linesPerPage = 45;
  const pages = [];
  for (let i = 0; i < contentLines.length; i += linesPerPage) {
    pages.push(contentLines.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) pages.push(['']);

  const objects = [];
  const add = (value) => {
    objects.push(value);
    return objects.length; // 1-based object id
  };

  const catalogId = add(null);
  const pagesId = add(null);
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pageIds = [];

  for (const pageLines of pages) {
    let y = 800;
    const commands = pageLines.map((chunk) => {
      const command = `1 0 0 1 50 ${y} Tm (${esc(chunk)}) Tj`;
      y -= 16;
      return command;
    });
    const stream = `BT /F1 10 Tf 0 g\n${commands.join('\n')}\nET`;
    const contentsId = add(
      `<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream`
    );
    const pageId = add(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentsId} 0 R >>`
    );
    pageIds.push(`${pageId} 0 R`);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return Buffer.from(pdf, 'utf8');
}