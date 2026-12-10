import { prisma } from '../db.js';
import { approvalUpdateData, plain, snapshotFor, writeHistory } from './approval.js';
import { recordAudit } from './audit.js';
import { getPlatformFeeRates } from './phase67/admin.js';

export const MIN_VERIFICATION_LEVEL = 1;

function formatFeeRate(rate) {
  const percent = Number(rate) * 100;
  const rounded = Math.round(percent * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

export function buildFeeTerms(homeownerFeeRate, contractorFeeRate) {
  const homeowner = formatFeeRate(homeownerFeeRate);
  const contractor = formatFeeRate(contractorFeeRate);
  if (Number(homeownerFeeRate) === 0) {
    return `No platform fee applies to the homeowner. Proposed contractor fee: ${contractor}%. These are proposed business terms only and are not represented as legally approved or collected silently by the platform.`;
  }
  return `Proposed homeowner fee: ${homeowner}%. Proposed contractor fee: ${contractor}%. These are proposed business terms only and are not represented as legally approved or collected silently by the platform.`;
}

export const AGREEMENT_TERMS = {
  paymentTerms:
    'The homeowner pays Continuous Craft for each milestone before the contractor starts it. The Continuous Craft team records each payment; no automatic collection is claimed. After the homeowner approves the completed work, Continuous Craft releases the milestone amount to the contractor minus the agreed contractor fee. If there is no reply within 3 days, the Continuous Craft team reviews it and nothing is approved automatically. If the project is cancelled midway, completed work is paid to the contractor at the agreed rate and the rest is refunded to the homeowner.',
  get feeTerms() {
    return buildFeeTerms(0.05, 0.1);
  },
  cancellationConditions:
    'Either party may cancel before work begins by giving written notice with the reason. After work begins, cancellation requires a written record of work completed, materials already procured and any directly incurred costs.',
  issueResolution:
    'Record the issue against the relevant project stage, attach available proof and agree a written resolution with the other party. An administrator reviews disputes before any stage is marked complete.',
};

export function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

async function assertActiveActor(client, actor) {
  if (!actor?.id) fail('Authentication required', 401);
  const user = await client.user.findUnique({ where: { id: actor.id } });
  if (!user || user.status !== 'active') fail('Account is not active', 403);
  return user;
}

async function audit(client, actor, action, targetType, targetId, before = null, after = null) {
  return recordAudit(client, { actor, action, targetType, targetId, before, after });
}

async function history(client, entityType, entityId, from, to, actor, reason = '') {
  return writeHistory(client, { entityType, entityId, from, to, actor, reason });
}

export function scopeData(scope) {
  if (!scope) return null;
  if (scope.readySnapshot) return plain(scope.readySnapshot);
  return plain({
    id: scope.id,
    briefId: scope.briefId,
    version: scope.version,
    status: scope.status,
    contactMethod: scope.contactMethod,
    contactAt: scope.contactAt,
    measurements: scope.measurements,
    roomRequirements: scope.roomRequirements,
    includedWork: scope.includedWork,
    excludedWork: scope.excludedWork,
    materialExpectations: scope.materialExpectations,
    notes: scope.notes,
  });
}

export function quoteData(quote) {
  if (!quote) return null;
  if (quote.approvedSnapshot) return plain(quote.approvedSnapshot);
  if (quote.quoteSnapshot) return plain(quote.quoteSnapshot);
  return plain(snapshotFor('quote', quote));
}

function quoteInputSnapshot(briefId, contractorId, input, invitationId) {
  return plain({
    briefId,
    contractorId,
    invitationId,
    scopeVersionId: input.scopeVersionId,
    packageId: input.packageId || null,
    packageLevel: input.packageLevel || null,
    amount: input.totalAmount,
    labourCost: input.labourCost,
    materialCost: input.materialCost,
    scope: input.scope,
    lineItems: input.lineItems,
    materialBrand: input.materialBrand,
    materialSpecification: input.materialSpecification,
    plywoodGrade: input.plywoodGrade,
    laminateSpecification: input.laminateSpecification,
    hardwareSpecification: input.hardwareSpecification,
    warranty: input.warranty,
    estimatedDuration: input.estimatedDuration,
    proposedStages: input.proposedStages,
    exclusions: input.exclusions,
    notes: input.notes,
    validUntil: input.validUntil,
  });
}

function quoteUpdateData(input) {
  return {
    scopeVersionId: input.scopeVersionId,
    packageId: input.packageId || null,
    packageLevel: input.packageLevel || null,
    amount: input.totalAmount,
    labourCost: input.labourCost,
    materialCost: input.materialCost,
    scope: input.scope,
    lineItems: input.lineItems,
    materialBrand: input.materialBrand,
    materialSpecification: input.materialSpecification,
    plywoodGrade: input.plywoodGrade,
    laminateSpecification: input.laminateSpecification,
    hardwareSpecification: input.hardwareSpecification,
    warranty: input.warranty,
    estimatedDuration: input.estimatedDuration,
    proposedStages: input.proposedStages,
    exclusions: input.exclusions,
    notes: input.notes,
    validUntil: input.validUntil,
  };
}

export async function findContractorProfile(userId) {
  return prisma.contractorProfile.findUnique({ where: { userId } });
}

export function contractorEligible(contractor, brief) {
  if (!contractor) return false;
  return (
    contractor.status === 'active' &&
    Number(contractor.verificationLevel) >= Number(brief.requiredVerificationLevel || MIN_VERIFICATION_LEVEL) &&
    contractor.approvalStatus === 'approved' &&
    Boolean(contractor.approvedSnapshot)
  );
}

export async function createScopeVersion(briefId, input, actor) {
  return prisma.$transaction(async (tx) => {
    await assertActiveActor(tx, actor);
    const brief = await tx.brief.findUnique({ where: { id: briefId } });
    if (!brief) fail('Brief not found', 404);

    const latest = await tx.briefScope.findFirst({
      where: { briefId },
      orderBy: { version: 'desc' },
    });

    const version = (latest?.version || 0) + 1;
    const data = {
      briefId,
      version,
      status: input.status,
      contactMethod: input.contactMethod,
      contactAt: input.contactAt || null,
      measurements: input.measurements,
      roomRequirements: input.roomRequirements,
      includedWork: input.includedWork,
      excludedWork: input.excludedWork,
      materialExpectations: input.materialExpectations,
      notes: input.notes,
      createdById: actor?.id || null,
    };
    if (input.status === 'ready') data.readySnapshot = scopeData(data);

    const scope = await tx.briefScope.create({ data });
    await history(tx, 'brief_scope', scope.id, null, scope.status, actor, `Scope version ${version}`);
    await audit(tx, actor, 'scope.create', 'brief_scope', scope.id, null, plain(scope));
    return scope;
  });
}

export async function inviteContractors(briefId, input, actor) {
  return prisma.$transaction(async (tx) => {
    await assertActiveActor(tx, actor);
    const brief = await tx.brief.findUnique({
      where: { id: briefId },
      include: { invitations: true },
    });
    if (!brief) fail('Brief not found', 404);
    if (brief.status !== 'open') fail('Only submitted briefs can be invited for quotation', 409);

    const scope = await tx.briefScope.findFirst({
      where: { id: input.scopeVersionId, briefId, status: 'ready' },
    });
    if (!scope) fail('An approved scope version is required', 409);

    const uniqueIds = [...new Set(input.contractorIds)];
    const activeInvitations = brief.invitations.filter((invitation) =>
      ['invited', 'quoted'].includes(invitation.status)
    ).length;
    const available = 3 - activeInvitations;
    if (uniqueIds.length > available) fail('A maximum of 3 active contractors can be invited per brief', 409);

    const contractors = await tx.contractorProfile.findMany({
      where: { id: { in: uniqueIds } },
    });
    if (contractors.length !== uniqueIds.length) fail('One or more contractors were not found', 404);

    for (const contractor of contractors) {
      if (!contractorEligible(contractor, brief)) {
        fail(`${contractor.businessName} is not eligible to quote this brief`, 409);
      }
    }

    const created = [];
    for (const contractorId of uniqueIds) {
      const existing = brief.invitations.find((invitation) => invitation.contractorId === contractorId);
      if (existing) continue;
      const invitation = await tx.briefInvitation.create({
        data: {
          briefId,
          contractorId,
          scopeVersionId: scope.id,
          invitedById: actor?.id || null,
        },
      });
      await history(tx, 'brief_invitation', invitation.id, null, 'invited', actor, `Scope version ${scope.version}`);
      await audit(tx, actor, 'brief.invite', 'brief_invitation', invitation.id, null, plain(invitation));
      created.push(invitation);
    }
    return created;
  });
}

export async function declineInvitation(invitationId, profile, actor) {
  return prisma.$transaction(async (tx) => {
    await assertActiveActor(tx, actor);
    const invitation = await tx.briefInvitation.findUnique({ where: { id: invitationId } });
    if (!invitation || invitation.contractorId !== profile.id) fail('Quote request not found', 404);
    if (invitation.status !== 'invited') {
      fail('Only an invitation that has not been quoted can be declined', 409);
    }
    const updated = await tx.briefInvitation.update({
      where: { id: invitationId },
      data: { status: 'declined' },
    });
    await history(tx, 'brief_invitation', invitationId, invitation.status, 'declined', actor, 'Declined by contractor');
    await audit(tx, actor, 'brief.invitation.decline', 'brief_invitation', invitationId, plain(invitation), plain(updated));
    return updated;
  });
}

export async function replaceInvitation(invitationId, input, actor) {
  return prisma.$transaction(async (tx) => {
    await assertActiveActor(tx, actor);
    const previous = await tx.briefInvitation.findUnique({
      where: { id: invitationId },
      include: { brief: { include: { invitations: true } } },
    });
    if (!previous) fail('Invitation not found', 404);
    if (!['declined', 'expired'].includes(previous.status)) {
      fail('Only a declined or expired invitation can be replaced', 409);
    }
    if (previous.brief.status !== 'open') fail('Only open briefs can be re-invited', 409);

    const active = previous.brief.invitations.filter((invitation) =>
      ['invited', 'quoted'].includes(invitation.status)
    );
    if (active.length >= 3) {
      fail('A maximum of 3 active contractors can be invited per brief', 409);
    }
    if (previous.brief.invitations.some((invitation) => invitation.contractorId === input.contractorId)) {
      fail('That contractor already has an invitation for this brief', 409);
    }

    const contractor = await tx.contractorProfile.findUnique({
      where: { id: input.contractorId },
    });
    if (!contractor) fail('Contractor not found', 404);
    if (!contractorEligible(contractor, previous.brief)) {
      fail(`${contractor.businessName} is not eligible to quote this brief`, 409);
    }

    const created = await tx.briefInvitation.create({
      data: {
        briefId: previous.briefId,
        contractorId: contractor.id,
        scopeVersionId: previous.scopeVersionId,
        invitedById: actor?.id || null,
      },
    });
    await history(
      tx,
      'brief_invitation',
      created.id,
      null,
      'invited',
      actor,
      `Replaces invitation ${previous.id}`
    );
    await audit(tx, actor, 'brief.invitation.replace', 'brief_invitation', created.id, plain(previous), plain(created));
    return created;
  });
}

async function loadInvitationForContractor(tx, invitationId, profile) {
  const invitation = await tx.briefInvitation.findUnique({
    where: { id: invitationId },
    include: {
      brief: { include: { homeowner: true } },
      scopeVersion: true,
    },
  });
  if (!invitation || invitation.contractorId !== profile.id) fail('Quote request not found', 404);
  return invitation;
}

export async function saveQuote(invitationId, profile, input, actor, quoteId = null) {
  return prisma.$transaction(async (tx) => {
    await assertActiveActor(tx, actor);
    const invitation = await loadInvitationForContractor(tx, invitationId, profile);
    if (invitation.status === 'expired') fail('This quote request has expired', 409);
    if (invitation.status === 'declined') fail('This quote request was declined', 409);
    if (invitation.brief.status !== 'open') fail('This brief is not open for quotations', 409);
    if (invitation.scopeVersionId !== input.scopeVersionId || invitation.scopeVersion?.status !== 'ready') {
      fail('Quotes must use the approved scope version', 409);
    }
    if (input.packageId) {
      const selectedPackage = await tx.package.findFirst({
        where: { id: input.packageId, contractorId: profile.id },
      });
      if (!selectedPackage) fail('Selected package not found', 404);
      assertPackageUsable(selectedPackage, 'Quotes');
    }

    const existing = await tx.quote.findUnique({ where: { invitationId } });
    if (quoteId && (!existing || existing.id !== quoteId)) fail('Quotation not found', 404);
    if (existing) {
      const editable = ['draft', 'rejected'].includes(existing.approvalStatus);
      if (!editable) fail('Submitted quotations cannot be edited', 409);
    }

    const previousSnapshot = existing ? quoteData(existing) : null;

    const quote = existing
      ? await tx.quote.update({
          where: { id: existing.id },
          data: {
            ...quoteUpdateData(input),
            ...approvalUpdateData(actor, { asDraft: input.saveAsDraft }),
            scopeSnapshot: scopeData(invitation.scopeVersion),
            quoteSnapshot: input.saveAsDraft ? existing.quoteSnapshot : quoteInputSnapshot(invitation.briefId, profile.id, input, invitationId),
            homeownerDecision: 'undecided',
            decisionReason: '',
            decidedAt: null,
            decidedById: null,
          },
        })
      : await tx.quote.create({
          data: {
            briefId: invitation.briefId,
            contractorId: profile.id,
            invitationId,
            scopeVersionId: input.scopeVersionId,
            ...quoteUpdateData(input),
            ...approvalUpdateData(actor, { asDraft: input.saveAsDraft }),
            scopeSnapshot: scopeData(invitation.scopeVersion),
            quoteSnapshot: input.saveAsDraft ? null : quoteInputSnapshot(invitation.briefId, profile.id, input, invitationId),
          },
        });

    const nextVersion = await tx.quoteVersion.aggregate({ where: { quoteId: quote.id }, _max: { version: true } });
    const versionNumber = (nextVersion._max.version || 0) + 1;
    await tx.quoteVersion.create({
      data: {
        quoteId: quote.id,
        version: versionNumber,
        snapshot: quoteInputSnapshot(invitation.briefId, profile.id, input, invitationId),
        note: input.saveAsDraft ? 'Draft saved' : 'Submitted for review',
      },
    });

    if (!input.saveAsDraft) {
      await tx.briefInvitation.update({ where: { id: invitationId }, data: { status: 'quoted' } });
    }

    await history(
      tx,
      'quote',
      quote.id,
      existing?.approvalStatus || null,
      quote.approvalStatus,
      actor,
      input.saveAsDraft ? 'Draft saved' : 'Quotation submitted'
    );
    await audit(
      tx,
      actor,
      input.saveAsDraft ? 'quote.draft' : 'quote.submit',
      'quote',
      quote.id,
      previousSnapshot,
      quoteData(quote)
    );
    return quote;
  });
}

export async function resetApprovedQuoteForRework(quoteId, actor, reason) {
  return prisma.$transaction(async (tx) => {
    await assertActiveActor(tx, actor);
    if (actor.role !== 'admin') fail('Admin access required', 403);
    const quote = await tx.quote.findUnique({ where: { id: quoteId } });
    if (!quote) fail('Quotation not found', 404);
    if (quote.approvalStatus !== 'approved') {
      fail('Only an approved quotation can be returned for rework', 409);
    }

    const [project, agreement] = await Promise.all([
      tx.project.findUnique({ where: { quoteId }, select: { id: true } }),
      tx.agreement.findFirst({ where: { quoteId }, select: { id: true } }),
    ]);
    if (project || agreement) {
      fail('This quotation is already part of an agreement or project and cannot be returned for rework', 409);
    }

    const updated = await tx.quote.update({
      where: { id: quoteId },
      data: {
        approvalStatus: 'rejected',
        rejectionReason: reason,
        reviewedAt: new Date(),
        reviewedById: actor.id,
        approvedSnapshot: null,
        submittedAt: null,
      },
    });
    await history(tx, 'quote', quoteId, quote.approvalStatus, 'rejected', actor, reason);
    await audit(tx, actor, 'quote.reset_for_rework', 'quote', quoteId, plain(quote), plain(updated));
    return updated;
  });
}

export async function requestClarification(quoteId, actor, message) {
  return prisma.$transaction(async (tx) => {
    await assertActiveActor(tx, actor);
    const quote = await tx.quote.findUnique({
      where: { id: quoteId },
      include: { brief: true },
    });
    if (!quote) fail('Quotation not found', 404);
    if (quote.brief.homeownerId !== actor.id) fail('Not your quotation', 403);
    if (!isQuoteVisibleToHomeowner(quote)) fail('Quotation is not available for clarification', 409);

    const clarification = await tx.quoteClarification.create({
      data: { quoteId, requestedById: actor.id, message },
    });
    await audit(tx, actor, 'quote.clarification.request', 'quote', quoteId, null, plain(clarification));
    return clarification;
  });
}

export async function respondClarification(clarificationId, profile, actor, response) {
  return prisma.$transaction(async (tx) => {
    await assertActiveActor(tx, actor);
    const clarification = await tx.quoteClarification.findUnique({
      where: { id: clarificationId },
      include: { quote: true },
    });
    if (!clarification || clarification.quote.contractorId !== profile.id) fail('Clarification not found', 404);
    if (clarification.status !== 'open') fail('Clarification is already answered', 409);

    const updated = await tx.quoteClarification.update({
      where: { id: clarificationId },
      data: { response, status: 'answered', respondedAt: new Date() },
    });
    await audit(tx, actor, 'quote.clarification.respond', 'quote_clarification', clarificationId, plain(clarification), plain(updated));
    return updated;
  });
}

export function isQuoteVisibleToHomeowner(quote) {
  return Boolean(quote && quote.approvalStatus === 'approved' && quote.approvedSnapshot);
}

function assertPackageUsable(pkg, subject = 'Agreements') {
  if (pkg.approvalStatus !== 'approved' || !pkg.approvedSnapshot) {
    fail(`${subject} can only use an approved package with an approved snapshot`, 409);
  }
}

function agreementBaseData(brief, quote, scope, version, previous, reason, overrides = {}, feeRates = {}) {
  const quoteSnapshot = quoteData(quote);
  const stages = Array.isArray(quoteSnapshot?.proposedStages) ? quoteSnapshot.proposedStages : [];
  const contractor = quote.contractor || {};
  const homeowner = brief.homeowner || {};
  const homeownerFeeRate = previous ? Number(previous.homeownerFeeRate) : Number(feeRates.homeownerFeeRate);
  const contractorFeeRate = previous ? Number(previous.contractorFeeRate) : Number(feeRates.contractorFeeRate);

  return {
    briefId: brief.id,
    quoteId: quote.id,
    version,
    previousVersionId: previous?.id || null,
    homeownerId: brief.homeownerId,
    contractorId: contractor.userId || null,
    createdById: null,
    scopeVersionId: scope?.id || quote.scopeVersionId || null,
    scopeSnapshot: scopeData(scope) || quote.scopeSnapshot || null,
    quoteSnapshot,
    packageSnapshot: quote.package?.approvedSnapshot
      ? plain(quote.package.approvedSnapshot)
      : null,
    homeownerDetails: plain({
      name: brief.homeownerName,
      phone: brief.phone,
      email: homeowner.email || null,
      location: brief.location,
    }),
    contractorDetails: plain({
      userId: contractor.userId || null,
      businessName: contractor.businessName || '',
      verificationLevel: contractor.verificationLevel || 0,
      email: contractor.user?.email || null,
      phone: contractor.phone || null,
      areasServed: contractor.areasServed || [],
      specialities: contractor.specialities || [],
    }),
    agreedAmount: quote.amount,
    timeline: quoteSnapshot?.estimatedDuration || '',
    stageSnapshot: plain(stages),
    warranty: quoteSnapshot?.warranty || '',
    exclusions: quoteSnapshot?.exclusions || [],
    cancellationConditions: AGREEMENT_TERMS.cancellationConditions,
    issueResolution: AGREEMENT_TERMS.issueResolution,
    paymentTerms: AGREEMENT_TERMS.paymentTerms,
    homeownerFeeRate,
    contractorFeeRate,
    feeTerms: buildFeeTerms(homeownerFeeRate, contractorFeeRate),
    status: 'awaiting_homeowner',
    homeownerAcceptedAt: null,
    contractorAcceptedAt: null,
    acceptedAt: null,
    cancelledAt: null,
    cancellationReason: '',
    amendmentReason: reason || '',
    ...overrides,
  };
}

async function createAgreementVersionInTx(tx, { brief, quote, scope, previous, actor, reason = '', overrides = {} }) {
  if (!quote.contractor?.userId) fail('Quotation has no contractor login', 409);
  if (quote.packageId) {
    if (!quote.package) fail('Selected package not found', 409);
    assertPackageUsable(quote.package);
  }

  const project = previous?.projectId
    ? { id: previous.projectId }
    : await tx.project.findUnique({ where: { quoteId: quote.id }, select: { id: true } });
  const version = (previous?.version || 0) + 1;
  const feeRates = previous ? null : await getPlatformFeeRates(tx);
  const data = agreementBaseData(brief, quote, scope, version, previous, reason, overrides, feeRates || {});
  data.createdById = actor?.id || null;
  if (project?.id) data.projectId = project.id;

  const agreement = await tx.agreement.create({ data });
  await history(tx, 'agreement', agreement.id, previous?.status || null, agreement.status, actor, reason || `Agreement version ${version}`);
  await audit(
    tx,
    actor,
    previous ? 'agreement.amend' : 'agreement.create',
    'agreement',
    agreement.id,
    previous ? plain(previous) : null,
    plain(agreement)
  );
  return agreement;
}

async function loadQuoteFull(tx, quoteId) {
  const quote = await tx.quote.findUnique({
    where: { id: quoteId },
    include: {
      brief: { include: { homeowner: true } },
      contractor: { include: { user: true } },
      package: true,
      scopeVersion: true,
    },
  });
  if (!quote) fail('Quotation not found', 404);
  return quote;
}

export async function decideQuote(quoteId, actor, decision, reason = '') {
  return prisma.$transaction(async (tx) => {
    await assertActiveActor(tx, actor);
    const quote = await loadQuoteFull(tx, quoteId);
    if (quote.brief.homeownerId !== actor.id) fail('Not your quotation', 403);
    if (!isQuoteVisibleToHomeowner(quote)) fail('Only approved quotations can be decided', 409);

    if (decision === 'reject') {
      if (quote.homeownerDecision === 'selected') fail('A selected quotation cannot be rejected', 409);
      const rejected = await tx.quote.update({
        where: { id: quoteId },
        data: {
          homeownerDecision: 'rejected',
          decisionReason: reason,
          decidedAt: new Date(),
          decidedById: actor.id,
        },
      });
      await history(tx, 'quote', quoteId, quote.homeownerDecision, 'rejected', actor, reason);
      await audit(tx, actor, 'quote.reject', 'quote', quoteId, plain(quote), plain(rejected));
      return { quote: rejected, agreement: null };
    }

    if (decision !== 'select') fail('Invalid quotation decision', 400);
    if (quote.homeownerDecision === 'rejected') fail('A rejected quotation cannot be selected', 409);
    if (quote.homeownerDecision === 'selected') fail('This quotation is already selected', 409);

    const claimed = await tx.brief.updateMany({
      where: { id: quote.briefId, selectedQuoteId: null },
      data: { selectedQuoteId: quoteId },
    });
    if (claimed.count !== 1) fail('A quotation has already been selected for this brief', 409);

    await tx.quote.update({
      where: { id: quoteId },
      data: {
        homeownerDecision: 'selected',
        decisionReason: reason,
        decidedAt: new Date(),
        decidedById: actor.id,
      },
    });
    await tx.quote.updateMany({
      where: {
        briefId: quote.briefId,
        id: { not: quoteId },
        homeownerDecision: 'undecided',
      },
      data: {
        homeownerDecision: 'rejected',
        decisionReason: 'Another quotation was selected',
        decidedAt: new Date(),
        decidedById: actor.id,
      },
    });

    const existingAgreement = await tx.agreement.findFirst({
      where: { quoteId },
      orderBy: { version: 'desc' },
    });
    const agreement = existingAgreement
      ? existingAgreement
      : await createAgreementVersionInTx(tx, {
          brief: quote.brief,
          quote,
          scope: quote.scopeVersion,
          previous: null,
          actor,
        });

    await history(tx, 'brief', quote.briefId, quote.brief.status, quote.brief.status, actor, 'Quotation selected');
    await audit(tx, actor, 'quote.select', 'quote', quoteId, plain(quote), { selectedQuoteId: quoteId });
    return { quote: await tx.quote.findUnique({ where: { id: quoteId } }), agreement };
  });
}

async function loadAgreementInTx(tx, agreementId) {
  const agreement = await tx.agreement.findUnique({
    where: { id: agreementId },
    include: { brief: true, quote: true },
  });
  if (!agreement) fail('Agreement not found', 404);
  return agreement;
}

function assertAgreementParty(agreement, actor, profile = null) {
  const isHomeowner = agreement.homeownerId === actor.id;
  const isContractor = Boolean(profile && agreement.contractorId === actor.id);
  if (!isHomeowner && !isContractor && actor.role !== 'admin') fail('Not your agreement', 403);
  return { isHomeowner, isContractor };
}

export async function acceptAgreement(agreementId, actor, role, profile = null) {
  return prisma.$transaction(async (tx) => {
    await assertActiveActor(tx, actor);
    const agreement = await loadAgreementInTx(tx, agreementId);
    const party = assertAgreementParty(agreement, actor, profile);
    if (agreement.status === 'cancelled') fail('Agreement is cancelled', 409);
    if (agreement.status === 'accepted') fail('Agreement is already accepted', 409);

    const before = plain(agreement);
    let update;
    let toStatus;
    if (role === 'homeowner') {
      if (!party.isHomeowner) fail('Not your agreement', 403);
      if (!['draft', 'awaiting_homeowner'].includes(agreement.status)) {
        fail('This agreement is not awaiting homeowner acceptance', 409);
      }
      toStatus = 'awaiting_contractor';
      update = { homeownerAcceptedAt: new Date(), status: toStatus };
    } else if (role === 'contractor') {
      if (!party.isContractor) fail('Not your agreement', 403);
      if (agreement.status !== 'awaiting_contractor') {
        fail('This agreement is not awaiting contractor acceptance', 409);
      }
      toStatus = 'accepted';
      update = { contractorAcceptedAt: new Date(), acceptedAt: new Date(), status: toStatus };
    } else {
      fail('Only the parties can accept an agreement', 403);
    }

    if (toStatus === 'accepted') {
      const stages = Array.isArray(agreement.stageSnapshot) ? agreement.stageSnapshot : [];
      if (!stages.length) fail('Agreement has no stages to start the project', 409);
      const stageTotal = stages.reduce((sum, stage) => sum + Number(stage.amount || 0), 0);
      if (Math.abs(stageTotal - Number(agreement.agreedAmount)) > 0.01) {
        fail('Agreement stages do not add up to the agreed amount', 409);
      }

      let project = await tx.project.findUnique({ where: { quoteId: agreement.quoteId } });
      if (!project) {
        project = await tx.project.create({
          data: {
            briefId: agreement.briefId,
            quoteId: agreement.quoteId,
            contractorId: agreement.quote.contractorId,
            homeownerId: agreement.homeownerId,
            status: 'planning',
          },
        });
        for (const [index, stage] of stages.entries()) {
          await tx.milestone.create({
            data: {
              projectId: project.id,
              title: stage.name || `Stage ${index + 1}`,
              description: stage.description || '',
              sequence: Number(stage.sequence) || index + 1,
              amount: Number(stage.amount || 0),
              status: 'awaiting_payment',
            },
          });
        }
      }
      // Every accepted version stays linked to the project so payments can
      // resolve the latest accepted terms, including after an amendment.
      update.projectId = project.id;
      await tx.brief.update({
        where: { id: agreement.briefId },
        data: { status: 'closed', closedAt: new Date() },
      });
    }

    const accepted = await tx.agreement.update({ where: { id: agreementId }, data: update });
    await history(tx, 'agreement', agreementId, agreement.status, toStatus, actor, role);
    await audit(tx, actor, `agreement.${role === 'homeowner' ? 'homeowner_accept' : 'contractor_accept'}`, 'agreement', agreementId, before, plain(accepted));
    return accepted;
  });
}

export async function cancelAgreement(agreementId, actor, reason, profile = null) {
  return prisma.$transaction(async (tx) => {
    await assertActiveActor(tx, actor);
    const agreement = await loadAgreementInTx(tx, agreementId);
    assertAgreementParty(agreement, actor, profile);
    if (agreement.status === 'accepted') {
      fail('Accepted agreements are immutable; create an amendment instead', 409);
    }
    if (agreement.status === 'cancelled') fail('Agreement is already cancelled', 409);

    const cancelled = await tx.agreement.update({
      where: { id: agreementId },
      data: { status: 'cancelled', cancelledAt: new Date(), cancellationReason: reason },
    });
    await history(tx, 'agreement', agreementId, agreement.status, 'cancelled', actor, reason);
    await audit(tx, actor, 'agreement.cancel', 'agreement', agreementId, plain(agreement), plain(cancelled));
    return cancelled;
  });
}

export async function amendAgreement(agreementId, input, actor, profile = null) {
  return prisma.$transaction(async (tx) => {
    await assertActiveActor(tx, actor);
    const current = await loadAgreementInTx(tx, agreementId);
    assertAgreementParty(current, actor, profile);
    const latest = await tx.agreement.findFirst({
      where: { briefId: current.briefId },
      orderBy: { version: 'desc' },
    });
    if (!latest || latest.id !== current.id) fail('Only the latest agreement version can be amended', 409);

    const quote = await loadQuoteFull(tx, current.quoteId);
    const scope = quote.scopeVersion;
    const overrides = {};
    for (const key of [
      'timeline',
      'warranty',
      'cancellationConditions',
      'issueResolution',
      'paymentTerms',
      'feeTerms',
    ]) {
      if (input[key] !== undefined) overrides[key] = input[key];
    }

    const feeRateChanged =
      input.homeownerFeeRate !== undefined || input.contractorFeeRate !== undefined;
    if (feeRateChanged) {
      if (actor.role !== 'admin') fail('Only an administrator can change agreement fee rates', 403);
      const nextHomeownerRate = input.homeownerFeeRate ?? Number(current.homeownerFeeRate);
      const nextContractorRate = input.contractorFeeRate ?? Number(current.contractorFeeRate);
      overrides.homeownerFeeRate = nextHomeownerRate;
      overrides.contractorFeeRate = nextContractorRate;
      if (input.feeTerms === undefined) {
        overrides.feeTerms = buildFeeTerms(nextHomeownerRate, nextContractorRate);
      }
    }

    const agreement = await createAgreementVersionInTx(tx, {
      brief: quote.brief,
      quote,
      scope,
      previous: current,
      actor,
      reason: input.reason,
      overrides,
    });

    if (feeRateChanged) {
      await audit(tx, actor, 'agreement.fee_rates_set', 'agreement', agreement.id, {
        agreementId: current.id,
        homeownerFeeRate: Number(current.homeownerFeeRate),
        contractorFeeRate: Number(current.contractorFeeRate),
      }, {
        agreementId: agreement.id,
        homeownerFeeRate: Number(agreement.homeownerFeeRate),
        contractorFeeRate: Number(agreement.contractorFeeRate),
        reason: input.reason,
      });
    }

    return agreement;
  });
}
