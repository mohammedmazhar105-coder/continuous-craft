import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireHomeowner } from '../middleware/auth.js';
import { writeThrottle } from '../middleware/security.js';
import {
  agreementActionSchema,
  agreementAmendmentSchema,
  briefCloseSchema,
  briefPhotoUploadSchema,
  briefSchema,
  clarificationSchema,
} from '../validation.js';
import {
  toAgreement,
  toBriefPhoto,
  toHomeownerBrief,
  toHomeownerQuote,
  toScope,
} from '../serializers.js';
import { recordAudit } from '../services/audit.js';
import { writeHistory } from '../services/approval.js';
import { saveUploadAndCommit, uploadMiddleware } from '../services/upload.js';
import {
  acceptAgreement,
  amendAgreement,
  cancelAgreement,
  decideQuote,
  isQuoteVisibleToHomeowner,
  requestClarification,
} from '../services/workflow.js';

export const homeownerRouter = Router();

homeownerRouter.use(requireHomeowner);
homeownerRouter.use(writeThrottle);

const isUuid = (value) => z.string().uuid().safeParse(value).success;
const badId = (res) => res.status(400).json({ error: 'Invalid id' });

const MAX_BRIEF_PHOTOS = 12;
const MAX_BRIEF_PHOTO_BYTES = 25 * 1024 * 1024;

const briefInclude = {
  scopes: { orderBy: { version: 'desc' } },
  invitations: { include: { contractor: true } },
  quotes: { include: { contractor: true } },
  photos: { orderBy: { createdAt: 'desc' } },
  homeowner: true,
};

const quoteInclude = {
  brief: true,
  contractor: true,
  clarifications: { orderBy: { createdAt: 'desc' } },
  versions: { orderBy: { version: 'desc' } },
};

async function ownBrief(req, res) {
  if (!isUuid(req.params.id)) {
    badId(res);
    return null;
  }
  const brief = await prisma.brief.findFirst({
    where: { id: req.params.id, homeownerId: req.user.id },
    include: briefInclude,
  });
  if (!brief) {
    res.status(404).json({ error: 'Brief not found' });
    return null;
  }
  return brief;
}

async function visibleQuote(req, res) {
  if (!isUuid(req.params.id)) {
    badId(res);
    return null;
  }
  const quote = await prisma.quote.findFirst({
    where: { id: req.params.id, brief: { homeownerId: req.user.id } },
    include: quoteInclude,
  });
  if (!quote || !isQuoteVisibleToHomeowner(quote)) {
    res.status(404).json({ error: 'Quotation not found' });
    return null;
  }
  return quote;
}

async function ownAgreement(req, res) {
  if (!isUuid(req.params.id)) {
    badId(res);
    return null;
  }
  const agreement = await prisma.agreement.findFirst({
    where: { id: req.params.id, homeownerId: req.user.id },
  });
  if (!agreement) {
    res.status(404).json({ error: 'Agreement not found' });
    return null;
  }
  return agreement;
}

homeownerRouter.get('/briefs', async (req, res, next) => {
  try {
    const briefs = await prisma.brief.findMany({
      where: { homeownerId: req.user.id },
      include: briefInclude,
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ briefs: briefs.map(toHomeownerBrief) });
  } catch (error) {
    return next(error);
  }
});

homeownerRouter.post('/briefs', async (req, res, next) => {
  try {
    const input = briefSchema.parse(req.body);
    const brief = await prisma.$transaction(async (tx) => {
      const created = await tx.brief.create({
        data: {
          homeownerId: req.user.id,
          homeownerName: input.homeownerName,
          phone: input.phone,
          title: input.title,
          description: input.description,
          location: input.location,
          areaSqft: input.areaSqft,
          propertyType: input.propertyType,
          flatSize: input.flatSize,
          bedrooms: input.bedrooms,
          projectType: input.projectType,
          requiredWork: input.requiredWork,
          budgetMin: input.budgetMin,
          budgetMax: input.budgetMax,
          preferredPackage: input.preferredPackage,
          expectedStart: input.expectedStart,
          additionalRequirements: input.additionalRequirements,
          status: input.saveAsDraft ? 'draft' : 'open',
          submittedAt: input.saveAsDraft ? null : new Date(),
        },
      });
      await writeHistory(tx, {
        entityType: 'brief',
        entityId: created.id,
        from: null,
        to: created.status,
        actor: req.user,
        reason: input.saveAsDraft ? 'Draft saved' : 'Brief submitted',
      });
      await recordAudit(tx, {
        actor: req.user,
        action: input.saveAsDraft ? 'brief.draft' : 'brief.submit',
        targetType: 'brief',
        targetId: created.id,
        after: { id: created.id, status: created.status },
      });
      return created;
    });
    return res.status(201).json({ brief: toHomeownerBrief(brief) });
  } catch (error) {
    return next(error);
  }
});

homeownerRouter.get('/briefs/:id', async (req, res, next) => {
  try {
    const brief = await ownBrief(req, res);
    if (!brief) return undefined;
    return res.json({ brief: toHomeownerBrief(brief) });
  } catch (error) {
    return next(error);
  }
});

homeownerRouter.put('/briefs/:id', async (req, res, next) => {
  try {
    const brief = await ownBrief(req, res);
    if (!brief) return undefined;
    if (brief.status !== 'draft') {
      return res.status(409).json({ error: 'Only draft briefs can be edited' });
    }
    const input = briefSchema.parse(req.body);
    const updated = await prisma.$transaction(async (tx) => {
      const record = await tx.brief.update({
        where: { id: brief.id },
        data: {
          homeownerName: input.homeownerName,
          phone: input.phone,
          title: input.title,
          description: input.description,
          location: input.location,
          areaSqft: input.areaSqft,
          propertyType: input.propertyType,
          flatSize: input.flatSize,
          bedrooms: input.bedrooms,
          projectType: input.projectType,
          requiredWork: input.requiredWork,
          budgetMin: input.budgetMin,
          budgetMax: input.budgetMax,
          preferredPackage: input.preferredPackage,
          expectedStart: input.expectedStart,
          additionalRequirements: input.additionalRequirements,
          status: input.saveAsDraft ? 'draft' : 'open',
          submittedAt: input.saveAsDraft ? null : new Date(),
        },
      });
      if (!input.saveAsDraft) {
        await writeHistory(tx, {
          entityType: 'brief',
          entityId: record.id,
          from: 'draft',
          to: 'open',
          actor: req.user,
          reason: 'Brief submitted',
        });
      }
      await recordAudit(tx, {
        actor: req.user,
        action: input.saveAsDraft ? 'brief.draft' : 'brief.submit',
        targetType: 'brief',
        targetId: record.id,
        before: { status: brief.status },
        after: { status: record.status },
      });
      return record;
    });
    return res.json({ brief: toHomeownerBrief(updated) });
  } catch (error) {
    return next(error);
  }
});

homeownerRouter.post('/briefs/:id/submit', async (req, res, next) => {
  try {
    const brief = await ownBrief(req, res);
    if (!brief) return undefined;
    if (brief.status !== 'draft') return res.status(409).json({ error: 'Brief is already submitted' });

    const updated = await prisma.$transaction(async (tx) => {
      const record = await tx.brief.update({
        where: { id: brief.id },
        data: { status: 'open', submittedAt: new Date() },
      });
      await writeHistory(tx, {
        entityType: 'brief',
        entityId: record.id,
        from: 'draft',
        to: 'open',
        actor: req.user,
        reason: 'Brief submitted',
      });
      await recordAudit(tx, {
        actor: req.user,
        action: 'brief.submit',
        targetType: 'brief',
        targetId: record.id,
        before: { status: 'draft' },
        after: { status: 'open' },
      });
      return record;
    });
    return res.json({ brief: toHomeownerBrief(updated) });
  } catch (error) {
    return next(error);
  }
});

homeownerRouter.post('/briefs/:id/close', async (req, res, next) => {
  try {
    const brief = await ownBrief(req, res);
    if (!brief) return undefined;
    if (brief.status === 'closed') return res.status(409).json({ error: 'Brief is already closed' });
    const input = briefCloseSchema.parse(req.body || {});

    const [activeQuotes, project] = await Promise.all([
      prisma.quote.count({
        where: { briefId: brief.id, approvalStatus: { in: ['pending', 'approved'] } },
      }),
      prisma.project.findFirst({ where: { briefId: brief.id }, select: { id: true } }),
    ]);
    if ((activeQuotes > 0 || project) && !input.confirm) {
      const reasons = [];
      if (activeQuotes > 0) reasons.push(`${activeQuotes} active quotation(s)`);
      if (project) reasons.push('a project');
      return res.status(409).json({
        error: `This brief still has ${reasons.join(' and ')}. Confirm closing it explicitly to continue.`,
        requiresConfirmation: true,
      });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const record = await tx.brief.update({
        where: { id: brief.id },
        data: { status: 'closed', closedAt: new Date() },
      });
      await writeHistory(tx, {
        entityType: 'brief',
        entityId: record.id,
        from: brief.status,
        to: 'closed',
        actor: req.user,
        reason: input.confirm ? 'Closed by homeowner with explicit confirmation' : 'Closed by homeowner',
      });
      await recordAudit(tx, {
        actor: req.user,
        action: 'brief.close',
        targetType: 'brief',
        targetId: record.id,
        before: { status: brief.status, activeQuotes, hasProject: Boolean(project) },
        after: { status: 'closed', confirmed: input.confirm },
      });
      return record;
    });
    return res.json({ brief: toHomeownerBrief(updated) });
  } catch (error) {
    return next(error);
  }
});

homeownerRouter.post('/briefs/:id/photos', uploadMiddleware, async (req, res, next) => {
  try {
    const brief = await ownBrief(req, res);
    if (!brief) return undefined;
    const input = briefPhotoUploadSchema.parse(req.body || {});
    if (brief.photos.length >= MAX_BRIEF_PHOTOS) {
      return res.status(409).json({
        error: `A brief can have at most ${MAX_BRIEF_PHOTOS} reference photos`,
      });
    }
    const photo = await saveUploadAndCommit(req.file, { isPrivate: true }, async (upload) => {
      return prisma.$transaction(async (tx) => {
        const existing = await tx.briefPhoto.aggregate({
          where: { briefId: brief.id },
          _count: { _all: true },
          _sum: { size: true },
        });
        if ((existing._count._all || 0) >= MAX_BRIEF_PHOTOS) {
          const error = new Error(`A brief can have at most ${MAX_BRIEF_PHOTOS} reference photos`);
          error.status = 409;
          throw error;
        }
        if (Number(existing._sum.size || 0) + upload.size > MAX_BRIEF_PHOTO_BYTES) {
          const error = new Error('Reference photos exceed the total size limit for this brief');
          error.status = 409;
          throw error;
        }
        const photo = await tx.briefPhoto.create({
          data: {
            briefId: brief.id,
            storagePath: upload.storagePath,
            url: upload.url,
            mimeType: upload.mimeType,
            size: upload.size,
            caption: input.caption,
            uploadedById: req.user.id,
          },
        });
        await recordAudit(tx, {
          actor: req.user,
          action: 'brief.photo.upload',
          targetType: 'brief',
          targetId: brief.id,
          after: { photoId: photo.id },
        });
        return photo;
      });
    });
    return res.status(201).json({ photo: toBriefPhoto(photo) });
  } catch (error) {
    return next(error);
  }
});

homeownerRouter.get('/briefs/:id/photos', async (req, res, next) => {
  try {
    const brief = await ownBrief(req, res);
    if (!brief) return undefined;
    return res.json({ photos: brief.photos.map(toBriefPhoto) });
  } catch (error) {
    return next(error);
  }
});

homeownerRouter.get('/briefs/:id/scopes', async (req, res, next) => {
  try {
    const brief = await ownBrief(req, res);
    if (!brief) return undefined;
    return res.json({ scopes: brief.scopes.map(toScope) });
  } catch (error) {
    return next(error);
  }
});

homeownerRouter.get('/briefs/:id/quotes', async (req, res, next) => {
  try {
    const brief = await ownBrief(req, res);
    if (!brief) return undefined;
    const quotes = await prisma.quote.findMany({
      where: {
        briefId: brief.id,
        approvalStatus: 'approved',
        approvedSnapshot: { not: null },
      },
      include: quoteInclude,
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ quotes: quotes.map(toHomeownerQuote) });
  } catch (error) {
    return next(error);
  }
});

homeownerRouter.get('/quotes/:id', async (req, res, next) => {
  try {
    const quote = await visibleQuote(req, res);
    if (!quote) return undefined;
    return res.json({ quote: toHomeownerQuote(quote) });
  } catch (error) {
    return next(error);
  }
});

homeownerRouter.get('/quotes/:id/versions', async (req, res, next) => {
  try {
    const quote = await visibleQuote(req, res);
    if (!quote) return undefined;
    return res.json({
      versions: quote.versions.map((version) => ({
        id: version.id,
        version: version.version,
        note: version.note,
        snapshot: version.snapshot,
        createdAt: version.createdAt,
      })),
    });
  } catch (error) {
    return next(error);
  }
});

homeownerRouter.post('/quotes/:id/clarifications', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return badId(res);
    const input = clarificationSchema.parse(req.body);
    const clarification = await requestClarification(req.params.id, req.user, input.message);
    return res.status(201).json({ clarification });
  } catch (error) {
    return next(error);
  }
});

const quoteDecisionSchema = z
  .object({ reason: z.string().trim().max(1000).default('') })
  .strict();

homeownerRouter.post('/quotes/:id/select', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return badId(res);
    const input = quoteDecisionSchema.parse(req.body || {});
    const result = await decideQuote(req.params.id, req.user, 'select', input.reason);
    return res.json({ quote: toHomeownerQuote(result.quote), agreement: toAgreement(result.agreement) });
  } catch (error) {
    return next(error);
  }
});

homeownerRouter.post('/quotes/:id/reject', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return badId(res);
    const input = quoteDecisionSchema.parse(req.body || {});
    const result = await decideQuote(req.params.id, req.user, 'reject', input.reason);
    return res.json({ quote: toHomeownerQuote(result.quote) });
  } catch (error) {
    return next(error);
  }
});

homeownerRouter.get('/agreements', async (req, res, next) => {
  try {
    const agreements = await prisma.agreement.findMany({
      where: { homeownerId: req.user.id },
      orderBy: [{ briefId: 'desc' }, { version: 'desc' }],
    });
    return res.json({ agreements: agreements.map(toAgreement) });
  } catch (error) {
    return next(error);
  }
});

homeownerRouter.get('/agreements/:id', async (req, res, next) => {
  try {
    const agreement = await ownAgreement(req, res);
    if (!agreement) return undefined;
    return res.json({ agreement: toAgreement(agreement) });
  } catch (error) {
    return next(error);
  }
});

homeownerRouter.post('/agreements/:id/accept', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return badId(res);
    const agreement = await acceptAgreement(req.params.id, req.user, 'homeowner');
    return res.json({ agreement: toAgreement(agreement) });
  } catch (error) {
    return next(error);
  }
});

homeownerRouter.post('/agreements/:id/cancel', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return badId(res);
    const input = agreementActionSchema.parse(req.body);
    if (input.action !== 'cancel') return res.status(400).json({ error: 'Expected cancel action' });
    const agreement = await cancelAgreement(req.params.id, req.user, input.reason);
    return res.json({ agreement: toAgreement(agreement) });
  } catch (error) {
    return next(error);
  }
});

homeownerRouter.post('/agreements/:id/amend', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return badId(res);
    const input = agreementAmendmentSchema.parse(req.body);
    const agreement = await amendAgreement(req.params.id, input, req.user);
    return res.status(201).json({ agreement: toAgreement(agreement) });
  } catch (error) {
    return next(error);
  }
});
