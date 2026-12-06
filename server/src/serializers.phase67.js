import {
  toFee,
  toPayment,
  toPublicContractor,
} from './serializers.js';
import { normalizePreferences } from './services/phase67/notifications.js';

// Phase 6/7 DTOs. Role scoping is enforced by the calling service/router; these
// helpers only decide which fields may leave the server.

const iso = (value) => (value ? new Date(value).toISOString() : null);

export function plain(value) {
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === 'object' && typeof value.toNumber === 'function') return value.toNumber();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item)]));
  }
  return value;
}

// Legacy notifications stored a bare `/messages/:id` link. Resolve the link
// for the signed-in role so a recipient always lands on a page they can open.
function roleScopedLink(record, viewerRole) {
  const stored = record.link || '';
  const match = stored.match(/\/messages\/([^/?#]+)/);
  const threadId = record.entityType === 'message_thread' ? record.entityId : match?.[1];
  if (!threadId) return stored;
  if (viewerRole === 'contractor') return `/contractor/messages/${threadId}`;
  if (viewerRole === 'homeowner') return `/homeowner/messages/${threadId}`;
  return stored;
}

export function toNotification(record, viewerRole = '') {
  return {
    id: record.id,
    type: record.type,
    title: record.title,
    body: record.body,
    entityType: record.entityType,
    entityId: record.entityId,
    link: roleScopedLink(record, viewerRole),
    readAt: iso(record.readAt),
    isUnread: !record.readAt,
    createdAt: iso(record.createdAt),
  };
}

export function toMessage(record) {
  return {
    id: record.id,
    threadId: record.threadId,
    senderId: record.senderId,
    body: record.body,
    readAt: iso(record.readAt),
    isRead: Boolean(record.readAt),
    createdAt: iso(record.createdAt),
  };
}

export function toThread(record, viewerId = null) {
  const messages = Array.isArray(record.messages)
    ? [...record.messages].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
    : [];
  const lastMessage = messages.length ? messages[messages.length - 1] : null;
  const unreadCount = messages.filter(
    (message) => message.senderId !== viewerId && !message.readAt
  ).length;
  const profile = record.contractor?.contractorProfile || null;
  return {
    id: record.id,
    projectId: record.projectId || null,
    subject: record.subject,
    status: record.status,
    homeownerId: record.homeownerId,
    contractorId: record.contractorId,
    contractor: profile ? toPublicContractor(profile) : null,
    lastMessage: lastMessage ? toMessage(lastMessage) : null,
    unreadCount,
    createdAt: iso(record.createdAt),
    updatedAt: iso(record.updatedAt),
  };
}

export function toThreadDetail(record, viewerId = null) {
  const messages = Array.isArray(record.messages)
    ? [...record.messages].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
    : [];
  return {
    ...toThread(record, viewerId),
    messages: messages.map(toMessage),
  };
}

export function toPublicContractorSummary(record) {
  if (!record) return null;
  return {
    ...toPublicContractor(record),
    verificationLevel: Number(record.verificationLevel || 0),
    status: record.status,
  };
}

export function toSavedContractor(record) {
  return {
    id: record.id,
    savedAt: iso(record.createdAt),
    contractor: toPublicContractorSummary(record.contractor),
  };
}

export function toHomeownerReview(record) {
  return {
    id: record.id,
    projectId: record.projectId,
    contractorId: record.contractorId,
    rating: record.rating,
    comment: record.comment,
    status: record.status,
    submittedAt: iso(record.submittedAt),
    moderatedAt: iso(record.moderatedAt),
    moderationReason: record.moderationReason || '',
    createdAt: iso(record.createdAt),
    updatedAt: iso(record.updatedAt),
  };
}

export function toAdminReview(record) {
  return {
    ...toHomeownerReview(record),
    contractorId: record.contractorId,
    contractorName: record.contractor?.businessName || '',
    homeownerName: record.homeowner?.name || '',
    moderatedById: record.moderatedById || null,
  };
}

// Public reviews never expose homeowner identity, moderation internals or
// contractor private fields. Callers only pass published rows.
export function toPublicReview(record) {
  return {
    id: record.id,
    rating: record.rating,
    comment: record.comment,
    submittedAt: iso(record.submittedAt),
    moderatedAt: iso(record.moderatedAt),
  };
}

export function toConfirmation(record) {
  if (!record) return null;
  return {
    id: record.id,
    paymentId: record.paymentId,
    contractorId: record.contractorId,
    note: record.note || '',
    createdAt: iso(record.createdAt),
  };
}

export function toPaymentExtended(record, { includeContractorUpi = false } = {}) {
  const payment = record.payment || record;
  const milestone = payment.milestone || {};
  const project = milestone.project || record.project || {};
  const confirmations = Array.isArray(payment.confirmations) ? payment.confirmations : [];
  const confirmation = confirmations.length
    ? [...confirmations].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0]
    : null;
  return {
    ...toPayment(payment),
    projectId: project.id || milestone.projectId || null,
    milestoneTitle: milestone.title || null,
    ...(includeContractorUpi
      ? { contractorUpiId: project.contractor?.upiId || null }
      : {}),
    confirmation: toConfirmation(confirmation),
    confirmationStatus: confirmation ? 'confirmed' : 'pending',
  };
}

export function toFeeExtended(record) {
  const fee = record.fee || record;
  const payment = fee.payment || record.payment || {};
  const milestone = payment.milestone || {};
  const project = milestone.project || record.project || {};
  return {
    ...toFee(fee),
    projectId: project.id || null,
    milestoneId: payment.milestoneId || milestone.id || null,
    upiRef: payment.upiRef || null,
    paymentStatus: payment.status || null,
  };
}

export function toUserSafe(record) {
  const counts = record._count || {};
  return {
    id: record.id,
    name: record.name || null,
    email: record.email,
    phone: record.phone || '',
    role: record.role,
    status: record.status,
    mustChangePassword: Boolean(record.mustChangePassword),
    notificationPrefs: normalizePreferences(record.notificationPrefs),
    createdAt: iso(record.createdAt),
    updatedAt: iso(record.updatedAt),
    contractor: record.contractorProfile
      ? {
          id: record.contractorProfile.id,
          businessName: record.contractorProfile.businessName,
          verificationLevel: Number(record.contractorProfile.verificationLevel || 0),
          approvalStatus: record.contractorProfile.approvalStatus,
        }
      : null,
    counts: {
      briefs: counts.briefs || 0,
      projects: counts.projects || 0,
      issuesRaised: counts.issuesRaised || 0,
      assignedIssues: counts.assignedIssues || 0,
      reviews: counts.reviews || 0,
      auditLogs: counts.auditLogs || 0,
      notifications: counts.notifications || 0,
    },
  };
}

export function toPlatformSetting(record, source = 'stored') {
  return {
    id: record.id || null,
    key: record.key,
    value: plain(record.value),
    description: record.description || '',
    source,
    updatedAt: iso(record.updatedAt),
  };
}

export function toVerificationReview(record) {
  return {
    id: record.id,
    contractorId: record.contractorId,
    reviewerId: record.reviewerId,
    reviewerEmail: record.reviewer?.email || null,
    level: record.level,
    decision: record.decision,
    checklist: plain(record.checklist || {}),
    notes: record.notes || '',
    createdAt: iso(record.createdAt),
  };
}

export function toAuditLog(record) {
  return {
    id: record.id,
    actorId: record.actorId || null,
    actorEmail: record.actor?.email || null,
    action: record.action,
    targetType: record.targetType,
    targetId: record.targetId,
    before: plain(record.before),
    after: plain(record.after),
    createdAt: iso(record.createdAt),
  };
}

export function toActivity(record) {
  const actor = record.actor || null;
  const role = actor?.role || null;
  const displayName =
    actor?.name ||
    actor?.contractorProfile?.businessName ||
    (role ? `${role[0].toUpperCase()}${role.slice(1)}` : 'System');
  return {
    id: record.id,
    entityType: record.entityType,
    entityId: record.entityId,
    fromStatus: record.fromStatus || null,
    toStatus: record.toStatus,
    actorName: displayName,
    actorRole: role || '',
    reason: record.reason || '',
    changedAt: iso(record.changedAt),
  };
}
