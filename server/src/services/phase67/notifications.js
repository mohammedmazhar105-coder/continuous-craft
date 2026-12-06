import { prisma } from '../../db.js';

// Internal notification centre only. No email, SMS, WhatsApp or external
// delivery provider is configured, contacted or implied by these helpers.
export const DEFAULT_NOTIFICATION_PREFERENCES = Object.freeze({
  inApp: true,
  milestones: true,
  issues: true,
  payments: true,
});

// New accounts inherit the admin-configured defaults. The stored setting is
// normalized against the built-in fallback so a missing or partial value can
// never create an account with undefined preferences.
export async function platformNotificationDefaults(client = prisma) {
  const row = await client.platformSetting.findUnique({
    where: { key: 'notificationDefaults' },
    select: { value: true },
  });
  return normalizePreferences(row?.value || DEFAULT_NOTIFICATION_PREFERENCES);
}

export function normalizePreferences(value) {
  let source = value;
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source);
    } catch {
      source = {};
    }
  }
  const prefs = source && typeof source === 'object' ? source : {};
  return Object.fromEntries(
    Object.keys(DEFAULT_NOTIFICATION_PREFERENCES).map((key) => [
      key,
      typeof prefs[key] === 'boolean' ? prefs[key] : DEFAULT_NOTIFICATION_PREFERENCES[key],
    ])
  );
}

const CATEGORY_KEYS = new Set(['milestones', 'issues', 'payments']);

/**
 * Create in-app notifications for the given user ids. `client` may be a Prisma
 * transaction client so dispatch is atomic with the originating write.
 */
export async function notifyUsers(
  client,
  recipientIds,
  { type, title, body, entityType, entityId, link = '', category = null, actorId = null } = {}
) {
  const db = client || prisma;
  const ids = [...new Set((recipientIds || []).filter(Boolean))].filter((id) => id !== actorId);
  if (!ids.length) return { count: 0, recipientIds: [] };

  const users = await db.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, notificationPrefs: true },
  });
  const allowedCategory = CATEGORY_KEYS.has(category) ? category : null;
  const recipients = users.filter((user) => {
    const prefs = normalizePreferences(user.notificationPrefs);
    if (!prefs.inApp) return false;
    if (allowedCategory && !prefs[allowedCategory]) return false;
    return true;
  });
  if (!recipients.length) return { count: 0, recipientIds: [] };

  await db.notification.createMany({
    data: recipients.map((user) => ({
      recipientId: user.id,
      type,
      title,
      body,
      entityType,
      entityId,
      link,
    })),
  });
  return { count: recipients.length, recipientIds: recipients.map((user) => user.id) };
}

export async function adminRecipientIds(client = prisma) {
  const admins = await client.user.findMany({
    where: { role: 'admin', status: 'active' },
    select: { id: true },
  });
  return admins.map((admin) => admin.id);
}

export async function listNotifications(client, recipientId, { page = 1, limit = 50 } = {}) {
  const [total, items] = await Promise.all([
    client.notification.count({ where: { recipientId } }),
    client.notification.findMany({
      where: { recipientId },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return { items, total };
}

export async function unreadNotificationCount(client, recipientId) {
  return client.notification.count({ where: { recipientId, readAt: null } });
}

export async function markNotificationRead(client, recipientId, notificationId) {
  const record = await client.notification.findFirst({
    where: { id: notificationId, recipientId },
  });
  if (!record) return null;
  if (record.readAt) return record;
  return client.notification.update({
    where: { id: record.id },
    data: { readAt: new Date() },
  });
}

export async function markAllNotificationsRead(client, recipientId) {
  return client.notification.updateMany({
    where: { recipientId, readAt: null },
    data: { readAt: new Date() },
  });
}

export async function getPreferences(client, userId) {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: { notificationPrefs: true },
  });
  if (!user) return null;
  return normalizePreferences(user.notificationPrefs);
}

export async function updatePreferences(client, userId, preferences) {
  return client.user.update({
    where: { id: userId },
    data: { notificationPrefs: normalizePreferences(preferences) },
    select: { notificationPrefs: true },
  });
}
