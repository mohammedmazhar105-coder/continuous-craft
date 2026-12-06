import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireContractor } from '../middleware/auth.js';
import {
  agreementActionSchema,
  agreementAmendmentSchema,
  clarificationResponseSchema,
  quoteSchema,
} from '../validation.js';
import {
  toAgreement,
  toClarification,
  toContractorBrief,
  toContractorQuote,
  toScope,
} from '../serializers.js';
import { activityHistory } from '../services/approval.js';
import {
  acceptAgreement,
  amendAgreement,
  cancelAgreement,
  declineInvitation,
  findContractorProfile,
  respondClarification,
  saveQuote,
} from '../services/workflow.js';

export const contractorWorkRouter = Router();

contractorWorkRouter.use(requireContractor);

const isUuid = (value) => z.string().uuid().safeParse(value).success;
const badId = (res) => res.status(400).json({ error: 'Invalid id' });

const invitationInclude = {
  brief: { include: { scopes: { orderBy: { version: 'desc' } } } },
  scopeVersion: true,
  quotes: { include: { contractor: true } },
};

const quoteInclude = {
  contractor: true,
  brief: true,
  scopeVersion: true,
  clarifications: { orderBy: { createdAt: 'desc' } },
  versions: { orderBy: { version: 'desc' } },
};

async function ownProfile(req, res) {
  const profile = await findContractorProfile(req.user.id);
  if (!profile) {
    res.status(404).json({ error: 'Contractor profile not found' });
    return null;
  }
  return profile;
}

async function ownInvitation(req, res, profile) {
  if (!isUuid(req.params.id)) {
    badId(res);
    return null;
  }
  const invitation = await prisma.briefInvitation.findUnique({
    where: { id: req.params.id },
    include: invitationInclude,
  });
  if (!invitation || invitation.contractorId !== profile.id) {
    res.status(404).json({ error: 'Quote request not found' });
    return null;
  }
  return invitation;
}

async function ownQuote(req, res, profile) {
  if (!isUuid(req.params.id)) {
    badId(res);
    return null;
  }
  const quote = await prisma.quote.findFirst({
    where: { id: req.params.id, contractorId: profile.id },
    include: quoteInclude,
  });
  if (!quote) {
    res.status(404).json({ error: 'Quotation not found' });
    return null;
  }
  return quote;
}

async function ownAgreement(req, res, profile) {
  if (!isUuid(req.params.id)) {
    badId(res);
    return null;
  }
  const agreement = await prisma.agreement.findFirst({
    where: { id: req.params.id, contractorId: req.user.id },
  });
  if (!agreement) {
    res.status(404).json({ error: 'Agreement not found' });
    return null;
  }
  return agreement;
}

function invitationView(invitation) {
  return {
    id: invitation.id,
    status: invitation.status,
    brief: toContractorBrief(invitation.brief),
    scope: toScope(invitation.scopeVersion),
    quote: invitation.quotes?.[0] ? toContractorQuote(invitation.quotes[0]) : null,
    createdAt: invitation.createdAt,
  };
}

contractorWorkRouter.get('/invitations', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return undefined;
    const invitations = await prisma.briefInvitation.findMany({
      where: { contractorId: profile.id },
      include: invitationInclude,
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ invitations: invitations.map(invitationView) });
  } catch (error) {
    return next(error);
  }
});

contractorWorkRouter.get('/invitations/:id', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return undefined;
    const invitation = await ownInvitation(req, res, profile);
    if (!invitation) return undefined;
    return res.json({ invitation: invitationView(invitation) });
  } catch (error) {
    return next(error);
  }
});

contractorWorkRouter.post('/invitations/:id/decline', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return undefined;
    if (!isUuid(req.params.id)) return badId(res);
    const invitation = await declineInvitation(req.params.id, profile, req.user);
    return res.json({ invitation: { id: invitation.id, status: invitation.status } });
  } catch (error) {
    return next(error);
  }
});

contractorWorkRouter.post('/invitations/:id/quote', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return undefined;
    const input = quoteSchema.parse(req.body);
    const quote = await saveQuote(req.params.id, profile, input, req.user);
    return res.status(201).json({ quote: toContractorQuote(quote) });
  } catch (error) {
    return next(error);
  }
});

contractorWorkRouter.put('/quotes/:id', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return undefined;
    const quote = await ownQuote(req, res, profile);
    if (!quote) return undefined;
    if (!quote.invitationId) return res.status(409).json({ error: 'Quotation has no invitation' });
    const input = quoteSchema.parse(req.body);
    const updated = await saveQuote(quote.invitationId, profile, input, req.user, quote.id);
    return res.json({ quote: toContractorQuote(updated) });
  } catch (error) {
    return next(error);
  }
});

contractorWorkRouter.get('/quotes', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return undefined;
    const quotes = await prisma.quote.findMany({
      where: { contractorId: profile.id },
      include: quoteInclude,
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ quotes: quotes.map(toContractorQuote) });
  } catch (error) {
    return next(error);
  }
});

contractorWorkRouter.get('/quotes/:id', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return undefined;
    const quote = await ownQuote(req, res, profile);
    if (!quote) return undefined;
    return res.json({
      quote: toContractorQuote(quote),
      versions: quote.versions,
      clarifications: quote.clarifications.map(toClarification),
    });
  } catch (error) {
    return next(error);
  }
});

contractorWorkRouter.get('/quotes/:id/history', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return undefined;
    const quote = await ownQuote(req, res, profile);
    if (!quote) return undefined;
    const [history, versions] = await Promise.all([
      activityHistory('quote', quote.id),
      prisma.quoteVersion.findMany({ where: { quoteId: quote.id }, orderBy: { version: 'desc' } }),
    ]);
    return res.json({ history, versions });
  } catch (error) {
    return next(error);
  }
});

contractorWorkRouter.post('/clarifications/:id/respond', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return undefined;
    if (!isUuid(req.params.id)) return badId(res);
    const input = clarificationResponseSchema.parse(req.body);
    const clarification = await respondClarification(req.params.id, profile, req.user, input.response);
    return res.json({ clarification: toClarification(clarification) });
  } catch (error) {
    return next(error);
  }
});

contractorWorkRouter.get('/agreements', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return undefined;
    const agreements = await prisma.agreement.findMany({
      where: { contractorId: req.user.id },
      orderBy: [{ createdAt: 'desc' }, { version: 'desc' }],
    });
    return res.json({ agreements: agreements.map(toAgreement) });
  } catch (error) {
    return next(error);
  }
});

contractorWorkRouter.get('/agreements/:id', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return undefined;
    const agreement = await ownAgreement(req, res, profile);
    if (!agreement) return undefined;
    return res.json({ agreement: toAgreement(agreement) });
  } catch (error) {
    return next(error);
  }
});

contractorWorkRouter.post('/agreements/:id/accept', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return undefined;
    if (!isUuid(req.params.id)) return badId(res);
    const agreement = await acceptAgreement(req.params.id, req.user, 'contractor', profile);
    return res.json({ agreement: toAgreement(agreement) });
  } catch (error) {
    return next(error);
  }
});

contractorWorkRouter.post('/agreements/:id/cancel', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return undefined;
    if (!isUuid(req.params.id)) return badId(res);
    const input = agreementActionSchema.parse(req.body);
    if (input.action !== 'cancel') return res.status(400).json({ error: 'Expected cancel action' });
    const agreement = await cancelAgreement(req.params.id, req.user, input.reason, profile);
    return res.json({ agreement: toAgreement(agreement) });
  } catch (error) {
    return next(error);
  }
});

contractorWorkRouter.post('/agreements/:id/amend', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return undefined;
    if (!isUuid(req.params.id)) return badId(res);
    const input = agreementAmendmentSchema.parse(req.body);
    const agreement = await amendAgreement(req.params.id, input, req.user, profile);
    return res.status(201).json({ agreement: toAgreement(agreement) });
  } catch (error) {
    return next(error);
  }
});
