import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAdmin } from '../middleware/auth.js';
import {
  agreementActionSchema,
  agreementAmendmentSchema,
  inviteSchema,
  replaceInvitationSchema,
  scopeVersionSchema,
} from '../validation.js';
import {
  toAdminBrief,
  toAdminQuote,
  toAgreement,
  toInvitation,
  toScope,
} from '../serializers.js';
import { statusHistory } from '../services/approval.js';
import {
  amendAgreement,
  cancelAgreement,
  createScopeVersion,
  inviteContractors,
  replaceInvitation,
  resetApprovedQuoteForRework,
} from '../services/workflow.js';

export const adminWorkRouter = Router();

adminWorkRouter.use(requireAdmin);

const isUuid = (value) => z.string().uuid().safeParse(value).success;
const badId = (res) => res.status(400).json({ error: 'Invalid id' });

const briefInclude = {
  homeowner: true,
  scopes: { orderBy: { version: 'desc' } },
  invitations: { include: { contractor: true } },
  quotes: { include: { contractor: true } },
  photos: true,
};

async function loadBrief(req, res) {
  if (!isUuid(req.params.id)) {
    badId(res);
    return null;
  }
  const brief = await prisma.brief.findUnique({ where: { id: req.params.id }, include: briefInclude });
  if (!brief) {
    res.status(404).json({ error: 'Brief not found' });
    return null;
  }
  return brief;
}

adminWorkRouter.get('/briefs', async (req, res, next) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const briefs = await prisma.brief.findMany({
      where: status ? { status } : undefined,
      include: briefInclude,
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ briefs: briefs.map(toAdminBrief) });
  } catch (error) {
    return next(error);
  }
});

adminWorkRouter.get('/briefs/:id', async (req, res, next) => {
  try {
    const brief = await loadBrief(req, res);
    if (!brief) return undefined;
    return res.json({ brief: toAdminBrief(brief) });
  } catch (error) {
    return next(error);
  }
});

adminWorkRouter.get('/briefs/:id/scopes', async (req, res, next) => {
  try {
    const brief = await loadBrief(req, res);
    if (!brief) return undefined;
    return res.json({ scopes: brief.scopes.map(toScope) });
  } catch (error) {
    return next(error);
  }
});

adminWorkRouter.post('/briefs/:id/scopes', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return badId(res);
    const input = scopeVersionSchema.parse(req.body);
    const scope = await createScopeVersion(req.params.id, input, req.user);
    return res.status(201).json({ scope: toScope(scope) });
  } catch (error) {
    return next(error);
  }
});

adminWorkRouter.get('/briefs/:id/invitations', async (req, res, next) => {
  try {
    const brief = await loadBrief(req, res);
    if (!brief) return undefined;
    return res.json({ invitations: brief.invitations.map(toInvitation) });
  } catch (error) {
    return next(error);
  }
});

adminWorkRouter.post('/briefs/:id/invitations', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return badId(res);
    const input = inviteSchema.parse(req.body);
    const invitations = await inviteContractors(req.params.id, input, req.user);
    return res.status(201).json({ invitations: invitations.map(toInvitation) });
  } catch (error) {
    return next(error);
  }
});

adminWorkRouter.post('/invitations/:id/replace', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return badId(res);
    const input = replaceInvitationSchema.parse(req.body);
    const invitation = await replaceInvitation(req.params.id, input, req.user);
    const stored = await prisma.briefInvitation.findUnique({
      where: { id: invitation.id },
      include: { contractor: true },
    });
    return res.status(201).json({ invitation: toInvitation(stored) });
  } catch (error) {
    return next(error);
  }
});

adminWorkRouter.post('/quotes/:id/reset', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return badId(res);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!reason) return res.status(400).json({ error: 'A reason is required' });
    const quote = await resetApprovedQuoteForRework(req.params.id, req.user, reason);
    return res.json({ quote: toAdminQuote(quote) });
  } catch (error) {
    return next(error);
  }
});

adminWorkRouter.get('/quotes', async (req, res, next) => {
  try {
    const quotes = await prisma.quote.findMany({
      include: {
        contractor: true,
        brief: { include: { homeowner: true } },
        clarifications: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({
      quotes: quotes.map((quote) => ({
        ...toAdminQuote(quote),
        homeownerEmail: quote.brief?.homeowner?.email || null,
      })),
    });
  } catch (error) {
    return next(error);
  }
});

adminWorkRouter.get('/quotes/:id/history', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return badId(res);
    const quote = await prisma.quote.findUnique({ where: { id: req.params.id } });
    if (!quote) return res.status(404).json({ error: 'Quotation not found' });
    const [history, versions] = await Promise.all([
      statusHistory('quote', req.params.id),
      prisma.quoteVersion.findMany({
        where: { quoteId: req.params.id },
        orderBy: { version: 'desc' },
      }),
    ]);
    return res.json({ history, versions });
  } catch (error) {
    return next(error);
  }
});

adminWorkRouter.get('/agreements', async (req, res, next) => {
  try {
    const agreements = await prisma.agreement.findMany({
      orderBy: [{ createdAt: 'desc' }, { version: 'desc' }],
    });
    return res.json({
      agreements: agreements.map((agreement) => toAgreement(agreement, { revealContacts: true })),
    });
  } catch (error) {
    return next(error);
  }
});

adminWorkRouter.post('/agreements/:id/cancel', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return badId(res);
    const input = agreementActionSchema.parse(req.body);
    if (input.action !== 'cancel') return res.status(400).json({ error: 'Expected cancel action' });
    const agreement = await cancelAgreement(req.params.id, req.user, input.reason);
    return res.json({ agreement: toAgreement(agreement, { revealContacts: true }) });
  } catch (error) {
    return next(error);
  }
});

adminWorkRouter.post('/agreements/:id/amend', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return badId(res);
    const input = agreementAmendmentSchema.parse(req.body);
    const agreement = await amendAgreement(req.params.id, input, req.user);
    return res.status(201).json({ agreement: toAgreement(agreement, { revealContacts: true }) });
  } catch (error) {
    return next(error);
  }
});
