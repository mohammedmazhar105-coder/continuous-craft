import { prisma } from './db.js';
import {
  CONTRACTOR_PUBLIC_FIELDS,
  PACKAGE_PUBLIC_FIELDS,
  PHOTO_PUBLIC_FIELDS,
} from './constants.js';
import { approvalDeadline } from './services/paymentConfig.js';

function pick(source, fields) {
  return Object.fromEntries(fields.map((field) => [field, source?.[field] ?? null]));
}

function approvalMeta(record) {
  return {
    approvalStatus: record.approvalStatus,
    submittedAt: record.submittedAt,
    reviewedAt: record.reviewedAt,
    rejectionReason: record.rejectionReason || '',
    hasLiveVersion: Boolean(record.approvedSnapshot),
  };
}

// Public DTOs read ONLY from the approved snapshot. A pending edit therefore
// cannot change what the public website shows.
export function toPublicContractor(record) {
  return {
    id: record.id,
    ...pick(record.approvedSnapshot || {}, CONTRACTOR_PUBLIC_FIELDS),
    createdAt: record.createdAt,
  };
}

export function toPublicPackage(record) {
  const snapshot = record.approvedSnapshot || {};
  return {
    id: record.id,
    contractor: record.contractorId,
    ...pick(snapshot, PACKAGE_PUBLIC_FIELDS),
    createdAt: record.createdAt,
  };
}

export function toPublicPhoto(record) {
  return {
    id: record.id,
    contractor: record.contractorId,
    ...pick(record.approvedSnapshot || {}, PHOTO_PUBLIC_FIELDS),
    createdAt: record.createdAt,
  };
}

export function toAdminContractor(record) {
  return {
    id: record.id,
    userId: record.userId,
    businessName: record.businessName,
    areasServed: record.areasServed || [],
    specialities: record.specialities || [],
    yearsWorking: record.yearsWorking || 0,
    teamSize: record.teamSize || 0,
    verificationLevel: record.verificationLevel || 0,
    status: record.status,
    phone: record.phone || '',
    upiId: record.upiId || '',
    udyamNumber: record.udyamNumber || '',
    udyamChecked: Boolean(record.udyamChecked),
    udyamCheckedAt: record.udyamCheckedAt || null,
    udyamCheckedById: record.udyamCheckedById || null,
    udyamCheckedByEmail: record.udyamCheckedBy?.email || null,
    idProofUrl: record.idProofUrl || '',
    references: record.references || [],
    adminNotes: record.adminNotes || '',
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...approvalMeta(record),
  };
}

// Contractor self-view: includes own private contact/identity fields needed for
// profile editing, but never admin-only notes or internal linkage metadata.
export function toContractorSelf(record) {
  return {
    id: record.id,
    businessName: record.businessName,
    areasServed: record.areasServed || [],
    specialities: record.specialities || [],
    yearsWorking: record.yearsWorking || 0,
    teamSize: record.teamSize || 0,
    verificationLevel: record.verificationLevel || 0,
    status: record.status,
    phone: record.phone || '',
    upiId: record.upiId || '',
    udyamNumber: record.udyamNumber || '',
    idProofUrl: record.idProofUrl || '',
    references: record.references || [],
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...approvalMeta(record),
  };
}

export function toAdminPackage(record) {
  return {
    id: record.id,
    contractor: record.contractorId,
    name: record.name,
    category: record.category,
    level: record.level,
    materials: record.materials || [],
    exclusions: record.exclusions || [],
    warranty: record.warranty || '',
    priceBasis: record.priceBasis || '',
    amount: Number(record.amount || 0),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...approvalMeta(record),
  };
}

export function toAdminPhoto(record) {
  return {
    id: record.id,
    contractor: record.contractorId,
    kind: record.kind,
    url: record.url,
    caption: record.caption || '',
    mimeType: record.mimeType,
    size: record.size,
    createdAt: record.createdAt,
    ...approvalMeta(record),
  };
}

// Public visibility follows the approved snapshot, not the current edit
// status: a pending edit must not take the live version offline.
const PUBLIC_CONTRACTOR_WHERE = {
  status: 'active',
  verificationLevel: { gte: 1 },
  approvalStatus: { not: 'paused' },
  approvedSnapshot: { not: null },
};

export const PUBLIC_DIRECTORY_DEFAULT_PAGE_SIZE = 12;
export const PUBLIC_DIRECTORY_MAX_PAGE_SIZE = 24;
export const PUBLIC_DIRECTORY_PREVIEW_LIMIT = 3;

function directoryFacets(records) {
  const areas = new Set();
  const specialities = new Set();
  for (const record of records) {
    const snapshot = record.approvedSnapshot || {};
    for (const area of snapshot.areasServed || []) areas.add(area);
    for (const speciality of snapshot.specialities || []) specialities.add(speciality);
  }
  return {
    areas: [...areas].sort((a, b) => a.localeCompare(b)),
    specialities: [...specialities].sort((a, b) => a.localeCompare(b)),
  };
}

// Server-side directory query. Filters run in the database, the page size is
// capped, and the public visibility predicate above always applies.
export async function findPublicContractors({
  q = '',
  area = '',
  speciality = '',
  packageLevel = '',
  verificationLevel = null,
  page = 1,
  pageSize = PUBLIC_DIRECTORY_DEFAULT_PAGE_SIZE,
} = {}) {
  const currentPage = Math.max(1, Number(page) || 1);
  const currentPageSize = Math.min(
    PUBLIC_DIRECTORY_MAX_PAGE_SIZE,
    Math.max(1, Number(pageSize) || PUBLIC_DIRECTORY_DEFAULT_PAGE_SIZE)
  );
  const where = { ...PUBLIC_CONTRACTOR_WHERE };
  const snapshotFilters = [];
  const search = String(q || '').trim();
  const areaValue = String(area || '').trim();
  const specialityValue = String(speciality || '').trim();

  // Directory filters read the approved snapshot so a pending edit cannot
  // change what the public can search or filter by.
  if (areaValue) {
    snapshotFilters.push({
      approvedSnapshot: { path: ['areasServed'], array_contains: [areaValue] },
    });
  }
  if (specialityValue) {
    snapshotFilters.push({
      approvedSnapshot: { path: ['specialities'], array_contains: [specialityValue] },
    });
  }
  if (packageLevel) {
    where.packages = {
      some: {
        approvalStatus: { not: 'paused' },
        approvedSnapshot: { path: ['level'], equals: packageLevel },
      },
    };
  }
  if (verificationLevel) {
    where.verificationLevel = { gte: Math.max(1, Number(verificationLevel)) };
  }
  if (search) {
    snapshotFilters.push({
      approvedSnapshot: { path: ['businessName'], string_contains: search, mode: 'insensitive' },
    });
  }
  if (snapshotFilters.length) where.AND = snapshotFilters;

  const [total, records, facetRecords] = await Promise.all([
    prisma.contractorProfile.count({ where }),
    prisma.contractorProfile.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (currentPage - 1) * currentPageSize,
      take: currentPageSize,
    }),
    prisma.contractorProfile.findMany({
      where: PUBLIC_CONTRACTOR_WHERE,
      select: { approvedSnapshot: true },
    }),
  ]);

  const contractorIds = records.map((record) => record.id);
  const [packagePreviews, photoPreviews] = contractorIds.length
    ? await Promise.all([
        prisma.package.findMany({
          where: {
            contractorId: { in: contractorIds },
            approvalStatus: { not: 'paused' },
            approvedSnapshot: { not: null },
            contractor: PUBLIC_CONTRACTOR_WHERE,
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.portfolioItem.findMany({
          where: {
            contractorId: { in: contractorIds },
            kind: { not: 'id' },
            approvalStatus: { not: 'paused' },
            approvedSnapshot: { not: null },
            contractor: PUBLIC_CONTRACTOR_WHERE,
          },
          orderBy: { createdAt: 'desc' },
        }),
      ])
    : [[], []];

  const groupPreviews = (rows, key) => {
    const grouped = new Map();
    for (const row of rows) {
      const list = grouped.get(row[key]) || [];
      if (list.length < PUBLIC_DIRECTORY_PREVIEW_LIMIT) {
        list.push(row);
        grouped.set(row[key], list);
      }
    }
    return grouped;
  };
  const packagesByContractor = groupPreviews(packagePreviews, 'contractorId');
  const photosByContractor = groupPreviews(photoPreviews, 'contractorId');

  return {
    contractors: records.map((record) => ({
      ...record,
      previewPackages: packagesByContractor.get(record.id) || [],
      previewPhotos: photosByContractor.get(record.id) || [],
    })),
    page: currentPage,
    pageSize: currentPageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / currentPageSize)),
    facets: directoryFacets(facetRecords),
  };
}

export async function findPublicContractor(id) {
  return prisma.contractorProfile.findFirst({ where: { ...PUBLIC_CONTRACTOR_WHERE, id } });
}

export async function findPublicPackages(contractorId = null) {
  return prisma.package.findMany({
    where: {
      approvalStatus: { not: 'paused' },
      approvedSnapshot: { not: null },
      ...(contractorId ? { contractorId } : {}),
      contractor: PUBLIC_CONTRACTOR_WHERE,
    },
    orderBy: { createdAt: 'desc' },
  });
}

export async function findPublicPhotos(contractorId) {
  return prisma.portfolioItem.findMany({
    where: {
      contractorId,
      kind: { not: 'id' },
      approvalStatus: { not: 'paused' },
      approvedSnapshot: { not: null },
      contractor: PUBLIC_CONTRACTOR_WHERE,
    },
    orderBy: { createdAt: 'desc' },
  });
}

// ---------------------------------------------------------------------------
// Phase 4 serializers. These DTOs are role-scoped; never reuse an admin DTO on
// a public or cross-user route.
// ---------------------------------------------------------------------------

function iso(value) {
  return value ? new Date(value).toISOString() : null;
}

function amount(value) {
  return value === null || value === undefined ? null : Number(value);
}

function jsonValue(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object' && typeof value.toNumber === 'function') return value.toNumber();
  if (Array.isArray(value)) return value.map((item) => jsonValue(item, null));
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, jsonValue(item, null)]));
  }
  return value;
}

export function toScope(scope) {
  return {
    id: scope.id,
    briefId: scope.briefId,
    version: scope.version,
    status: scope.status,
    contactMethod: scope.contactMethod || '',
    contactAt: iso(scope.contactAt),
    measurements: jsonValue(scope.measurements, []),
    roomRequirements: jsonValue(scope.roomRequirements, []),
    includedWork: scope.includedWork || [],
    excludedWork: scope.excludedWork || [],
    materialExpectations: scope.materialExpectations || [],
    notes: scope.notes || '',
    hasReadySnapshot: Boolean(scope.readySnapshot),
    createdById: scope.createdById,
    createdAt: iso(scope.createdAt),
  };
}

function briefCommon(brief) {
  return {
    id: brief.id,
    homeownerId: brief.homeownerId,
    title: brief.title || '',
    description: brief.description || '',
    location: brief.location || '',
    areaSqft: brief.areaSqft || 0,
    propertyType: brief.propertyType || '',
    flatSize: brief.flatSize || '',
    bedrooms: brief.bedrooms || 0,
    projectType: brief.projectType || '',
    requiredWork: brief.requiredWork || [],
    budgetMin: amount(brief.budgetMin),
    budgetMax: amount(brief.budgetMax),
    preferredPackage: brief.preferredPackage,
    expectedStart: iso(brief.expectedStart),
    additionalRequirements: brief.additionalRequirements || '',
    requiredVerificationLevel: brief.requiredVerificationLevel || 0,
    timeline: brief.timeline || '',
    status: brief.status,
    submittedAt: iso(brief.submittedAt),
    closedAt: iso(brief.closedAt),
    selectedQuoteId: brief.selectedQuoteId || null,
    scopeStatus: brief.scopes?.[0]?.status || null,
    scopeVersion: brief.scopes?.[0]?.version || null,
    createdAt: iso(brief.createdAt),
    updatedAt: iso(brief.updatedAt),
  };
}

// Homeowners see their own contact details; contractors do not.
export function toHomeownerBrief(brief) {
  return {
    ...briefCommon(brief),
    homeownerName: brief.homeownerName || '',
    phone: brief.phone || '',
    scopeCount: brief.scopes?.length ?? 0,
    invitationCount: brief.invitations?.length ?? 0,
    quoteCount: brief.quotes?.length ?? 0,
  };
}

export function toAdminBrief(brief) {
  return {
    ...toHomeownerBrief(brief),
    homeownerEmail: brief.homeowner?.email || null,
    ...(Array.isArray(brief.photos) ? { photos: brief.photos.map(toBriefPhoto) } : {}),
  };
}

export function toContractorBrief(brief) {
  const common = briefCommon(brief);
  delete common.homeownerId;
  return common;
}

export function toBriefPhoto(photo) {
  return {
    id: photo.id,
    briefId: photo.briefId,
    caption: photo.caption || '',
    mimeType: photo.mimeType,
    size: photo.size,
    viewUrl: `/api/briefs/${photo.briefId}/photos/${photo.id}/file`,
    createdAt: iso(photo.createdAt),
  };
}

export function toInvitation(invitation) {
  const contractor = invitation.contractor || {};
  return {
    id: invitation.id,
    briefId: invitation.briefId,
    contractorId: invitation.contractorId,
    scopeVersionId: invitation.scopeVersionId || null,
    status: invitation.status,
    contractor: {
      id: contractor.id || null,
      businessName: contractor.businessName || '',
      verificationLevel: contractor.verificationLevel || 0,
      areasServed: contractor.areasServed || [],
      specialities: contractor.specialities || [],
    },
    createdAt: iso(invitation.createdAt),
  };
}

function quoteTerms(record) {
  const source = record.approvedSnapshot || record.quoteSnapshot || record;
  return {
    contractorId: record.contractorId,
    scopeVersionId: record.scopeVersionId || source.scopeVersionId || null,
    packageId: source.packageId || record.packageId || null,
    packageLevel: source.packageLevel || record.packageLevel || null,
    amount: amount(source.amount ?? record.amount),
    labourCost: amount(source.labourCost ?? record.labourCost),
    materialCost: amount(source.materialCost ?? record.materialCost),
    scope: source.scope ?? record.scope ?? '',
    lineItems: jsonValue(source.lineItems ?? record.lineItems, []),
    materialBrand: source.materialBrand ?? record.materialBrand ?? '',
    materialSpecification: source.materialSpecification ?? record.materialSpecification ?? '',
    plywoodGrade: source.plywoodGrade ?? record.plywoodGrade ?? '',
    laminateSpecification: source.laminateSpecification ?? record.laminateSpecification ?? '',
    hardwareSpecification: source.hardwareSpecification ?? record.hardwareSpecification ?? '',
    warranty: source.warranty ?? record.warranty ?? '',
    estimatedDuration: source.estimatedDuration ?? record.estimatedDuration ?? '',
    proposedStages: jsonValue(source.proposedStages ?? record.proposedStages, []),
    exclusions: source.exclusions ?? record.exclusions ?? [],
    notes: source.notes ?? record.notes ?? '',
    validUntil: iso(source.validUntil ?? record.validUntil),
  };
}

function quoteContractor(record) {
  const contractor = record.contractor || {};
  return {
    id: contractor.id || null,
    businessName: contractor.businessName || '',
    verificationLevel: contractor.verificationLevel || 0,
    areasServed: contractor.areasServed || [],
    specialities: contractor.specialities || [],
  };
}

function quoteBase(record) {
  return {
    id: record.id,
    briefId: record.briefId,
    contractor: quoteContractor(record),
    ...quoteTerms(record),
    approvalStatus: record.approvalStatus,
    submittedAt: iso(record.submittedAt),
    reviewedAt: iso(record.reviewedAt),
    hasLiveVersion: Boolean(record.approvedSnapshot),
    homeownerDecision: record.homeownerDecision,
    decisionReason: record.decisionReason || '',
    decidedAt: iso(record.decidedAt),
    clarificationCount: record.clarificationCount ?? record.clarifications?.length ?? 0,
    createdAt: iso(record.createdAt),
    updatedAt: iso(record.updatedAt),
  };
}

export function toHomeownerQuote(record) {
  return quoteBase(record);
}

export function toContractorQuote(record) {
  return {
    ...quoteBase(record),
    contractorId: record.contractorId,
    invitationId: record.invitationId || null,
    rejectionReason: record.rejectionReason || '',
    scopeSnapshot: jsonValue(record.scopeSnapshot, null),
  };
}

export function toAdminQuote(record) {
  return toContractorQuote(record);
}

export function toClarification(record) {
  return {
    id: record.id,
    quoteId: record.quoteId,
    requestedById: record.requestedById,
    message: record.message,
    response: record.response || '',
    status: record.status,
    createdAt: iso(record.createdAt),
    respondedAt: iso(record.respondedAt),
  };
}

function withoutCounterpartyContacts(details) {
  const value = jsonValue(details, {});
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const { email, phone, ...rest } = value;
  return rest;
}

export function toAgreement(record, { revealContacts = false } = {}) {
  // Counterparty contact details are revealed only once both parties have
  // accepted. Admin views may opt in explicitly with revealContacts: true.
  const bothAccepted =
    record.status === 'accepted' &&
    Boolean(record.homeownerAcceptedAt) &&
    Boolean(record.contractorAcceptedAt);
  const shareContacts = revealContacts || bothAccepted;
  return {
    id: record.id,
    briefId: record.briefId,
    quoteId: record.quoteId,
    projectId: record.projectId || null,
    version: record.version,
    previousVersionId: record.previousVersionId || null,
    homeownerId: record.homeownerId,
    contractorId: record.contractorId,
    status: record.status,
    homeownerDetails: shareContacts
      ? jsonValue(record.homeownerDetails, {})
      : withoutCounterpartyContacts(record.homeownerDetails),
    contractorDetails: shareContacts
      ? jsonValue(record.contractorDetails, {})
      : withoutCounterpartyContacts(record.contractorDetails),
    scopeVersionId: record.scopeVersionId || null,
    scopeSnapshot: jsonValue(record.scopeSnapshot, {}),
    quoteSnapshot: jsonValue(record.quoteSnapshot, {}),
    packageSnapshot: jsonValue(record.packageSnapshot, null),
    agreedAmount: amount(record.agreedAmount),
    timeline: record.timeline || '',
    stageSnapshot: jsonValue(record.stageSnapshot, []),
    warranty: record.warranty || '',
    exclusions: record.exclusions || [],
    cancellationConditions: record.cancellationConditions || '',
    issueResolution: record.issueResolution || '',
    paymentTerms: record.paymentTerms || '',
    homeownerFeeRate: amount(record.homeownerFeeRate),
    contractorFeeRate: amount(record.contractorFeeRate),
    feeTerms: record.feeTerms || '',
    homeownerAcceptedAt: iso(record.homeownerAcceptedAt),
    contractorAcceptedAt: iso(record.contractorAcceptedAt),
    acceptedAt: iso(record.acceptedAt),
    cancelledAt: iso(record.cancelledAt),
    cancellationReason: record.cancellationReason || '',
    amendmentReason: record.amendmentReason || '',
    createdAt: iso(record.createdAt),
    updatedAt: iso(record.updatedAt),
  };
}

// ---------------------------------------------------------------------------
// Phase 5 DTOs. These are role-scoped by the calling router. Proof records
// intentionally expose neither storagePath nor a public URL.
// ---------------------------------------------------------------------------

export function toMilestoneProof(record) {
  return {
    id: record.id,
    milestoneId: record.milestoneId,
    uploadedById: record.uploadedById || null,
    mimeType: record.mimeType,
    size: record.size,
    caption: record.caption || '',
    createdAt: iso(record.createdAt),
  };
}

export function toMilestone(record) {
  return {
    id: record.id,
    projectId: record.projectId,
    title: record.title,
    description: record.description || '',
    sequence: record.sequence,
    amount: amount(record.amount),
    status: record.status,
    dueDate: iso(record.dueDate),
    paidAt: iso(record.paidAt),
    fundedAt: iso(record.fundedAt),
    completionSubmittedAt: iso(record.completionSubmittedAt),
    approvalDueAt: iso(approvalDeadline(record.completionSubmittedAt)),
    approvedAt: iso(record.approvedAt),
    releasedAt: iso(record.releasedAt),
    settledAt: iso(record.settledAt),
    createdAt: iso(record.createdAt),
    updatedAt: iso(record.updatedAt),
    ...(Array.isArray(record.proofs) ? { proofs: record.proofs.map(toMilestoneProof) } : {}),
    ...(Array.isArray(record.ledgerEntries)
      ? { ledgerEntries: record.ledgerEntries.map(toLedgerEntry) }
      : {}),
  };
}

export function toProject(record) {
  const accepted = Array.isArray(record.agreements) ? record.agreements[0] : null;
  return {
    id: record.id,
    briefId: record.briefId,
    quoteId: record.quoteId,
    contractorId: record.contractorId,
    homeownerId: record.homeownerId,
    status: record.status,
    startedAt: iso(record.startedAt),
    completedAt: iso(record.completedAt),
    createdAt: iso(record.createdAt),
    updatedAt: iso(record.updatedAt),
    ...(Array.isArray(record.milestones) ? { milestones: record.milestones.map(toMilestone) } : {}),
    ...(accepted
      ? {
          feeSnapshot: {
            homeownerFeeRate: amount(accepted.homeownerFeeRate),
            contractorFeeRate: amount(accepted.contractorFeeRate),
            feeTerms: accepted.feeTerms || '',
            paymentTerms: accepted.paymentTerms || '',
          },
        }
      : {}),
  };
}

export function toIssue(record) {
  return {
    id: record.id,
    projectId: record.projectId,
    milestoneId: record.milestoneId || null,
    raisedById: record.raisedById,
    assignedAdminId: record.assignedAdminId || null,
    title: record.title,
    description: record.description,
    status: record.status,
    resolution: record.resolution || '',
    decision: record.decision || '',
    decisionReason: record.decisionReason || '',
    resolvedById: record.resolvedById || null,
    resolvedAt: iso(record.resolvedAt),
    createdAt: iso(record.createdAt),
    updatedAt: iso(record.updatedAt),
  };
}

export function toLedgerEntry(record) {
  return {
    id: record.id,
    projectId: record.projectId,
    milestoneId: record.milestoneId || null,
    type: record.type,
    amount: amount(record.amount),
    reference: record.reference || '',
    note: record.note || '',
    provider: record.provider,
    recordedById: record.recordedById,
    createdAt: iso(record.createdAt),
  };
}

export function toPayment(record) {
  return {
    id: record.id,
    milestoneId: record.milestoneId,
    amount: amount(record.amount),
    upiRef: record.upiRef,
    status: record.status,
    paidAt: iso(record.paidAt),
    createdAt: iso(record.createdAt),
  };
}

export function toFee(record) {
  return {
    id: record.id,
    paymentId: record.paymentId,
    payerRole: record.payerRole,
    rate: amount(record.rate),
    amount: amount(record.amount),
    status: record.status,
    correctsId: record.correctsId || null,
    createdAt: iso(record.createdAt),
  };
}
