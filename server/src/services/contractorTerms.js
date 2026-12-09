import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireContractor } from '../middleware/auth.js';
import { recordAudit } from './audit.js';

export const CONTRACTOR_PLATFORM_TERMS_VERSION = '2026-12-09';

export async function getContractorTermsStatus(userId) {
  const profile = await prisma.contractorProfile.findUnique({ where: { userId } });
  if (!profile) return null;
  return {
    version: CONTRACTOR_PLATFORM_TERMS_VERSION,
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