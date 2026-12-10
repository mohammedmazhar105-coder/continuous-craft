import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireContractor } from '../middleware/auth.js';
import { recordAudit } from './audit.js';
import { PAYMENT_WORDING } from '../../../shared/paymentWording.js';

export const CONTRACTOR_PLATFORM_TERMS_VERSION = '2026-12-09';

export const CONTRACTOR_PLATFORM_TERMS = [
  'You use Continuous Craft as a marketplace and record-keeping platform.',
  'Homeowners pay Continuous Craft for milestones. Continuous Craft records money received and releases/refunds only when an admin records them.',
  'You must provide truthful profile, quotation, proof, and completion information.',
  'Fee terms shown in agreements are the rates that apply to that agreement snapshot.',
  'Disputes and cancellation settlements are reviewed by admin against the written scope and evidence.',
  PAYMENT_WORDING.releasedToContractorHelp,
];

function esc(s = '') {
  return String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export function contractorTermsPdfBuffer({ version, acceptedAt, acceptedVersion } = {}) {
  const lines = [
    'Continuous Craft - Contractor Platform Terms',
    '',
    `Terms version: ${version || CONTRACTOR_PLATFORM_TERMS_VERSION}`,
    `Accepted version: ${acceptedVersion || '-'}`,
    `Accepted at: ${acceptedAt || '-'}`,
    '',
    'Terms',
    ...CONTRACTOR_PLATFORM_TERMS.map((item, index) => `${index + 1}. ${item}`),
    '',
    `Generated at: ${new Date().toISOString()}`,
  ];

  const contentLines = [];
  for (const line of lines) {
    const chunks = String(line).match(/.{1,95}/g) || [''];
    for (const chunk of chunks) contentLines.push(chunk);
  }
  const linesPerPage = 45;
  const pages = [];
  for (let i = 0; i < contentLines.length; i += linesPerPage) pages.push(contentLines.slice(i, i + linesPerPage));
  if (pages.length === 0) pages.push(['']);

  const objects = [];
  const add = (value) => { objects.push(value); return objects.length; };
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
    const contentsId = add(`<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream`);
    const pageId = add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentsId} 0 R >>`);
    pageIds.push(`${pageId} 0 R`);
  }
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.join(' ')}] /Count ${pageIds.length} >>`;
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) { offsets.push(Buffer.byteLength(pdf, 'utf8')); pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`; }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return Buffer.from(pdf, 'utf8');
}

export async function getContractorTermsStatus(userId) {
  const profile = await prisma.contractorProfile.findUnique({ where: { userId } });
  if (!profile) return null;
  return {
    version: CONTRACTOR_PLATFORM_TERMS_VERSION,
    terms: CONTRACTOR_PLATFORM_TERMS,
    accepted: profile.platformTermsVersion === CONTRACTOR_PLATFORM_TERMS_VERSION && Boolean(profile.platformTermsAcceptedAt),
    acceptedAt: profile.platformTermsAcceptedAt,
    acceptedVersion: profile.platformTermsVersion,
  };
}

export async function acceptContractorPlatformTerms(userId) {
  const profile = await prisma.contractorProfile.findUnique({ where: { userId } });
  if (!profile) {
    const err = new Error('Contractor profile not found');
    err.status = 404;
    throw err;
  }
  if (profile.platformTermsVersion === CONTRACTOR_PLATFORM_TERMS_VERSION && profile.platformTermsAcceptedAt) {
    return profile;
  }
  const before = { platformTermsVersion: profile.platformTermsVersion, platformTermsAcceptedAt: profile.platformTermsAcceptedAt };
  const updated = await prisma.contractorProfile.update({
    where: { id: profile.id },
    data: { platformTermsVersion: CONTRACTOR_PLATFORM_TERMS_VERSION, platformTermsAcceptedAt: new Date() },
  });
  await recordAudit(prisma, {
    actor: { id: userId, email: '' },
    action: 'contractor.terms.accept',
    targetType: 'contractor_profile',
    targetId: profile.id,
    before,
    after: { platformTermsVersion: updated.platformTermsVersion, platformTermsAcceptedAt: updated.platformTermsAcceptedAt },
  });
  return updated;
}