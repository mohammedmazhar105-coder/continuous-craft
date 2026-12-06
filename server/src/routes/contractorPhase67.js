import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireContractor } from '../middleware/auth.js';
import {
  messageReplySchema,
  notificationPreferencesSchema,
  notificationQuerySchema,
  paginationMeta,
  paymentConfirmationSchema,
} from '../validation.phase67.js';
import { confirmPayment, contractorPayments } from '../services/phase67/payments.js';
import {
  getThread,
  listThreads,
  markThreadRead,
  replyToThread,
} from '../services/phase67/communication.js';
import {
  getPreferences,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  normalizePreferences,
  unreadNotificationCount,
  updatePreferences,
} from '../services/phase67/notifications.js';
import { toNotification } from '../serializers.phase67.js';

export const contractorPhase67Router = Router();

contractorPhase67Router.use(requireContractor);

const isUuid = (value) => z.string().uuid().safeParse(value).success;
const route = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);

contractorPhase67Router.get(
  '/payments',
  route(async (req, res) => res.json({ payments: await contractorPayments(req.user) }))
);

contractorPhase67Router.post(
  '/payments/:id/confirm',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const input = paymentConfirmationSchema.parse(req.body || {});
    return res.json(await confirmPayment(req.user, req.params.id, input));
  })
);

contractorPhase67Router.get(
  '/messages',
  route(async (req, res) => res.json({ threads: await listThreads(req.user) }))
);

contractorPhase67Router.get(
  '/messages/:threadId',
  route(async (req, res) => {
    if (!isUuid(req.params.threadId)) return res.status(400).json({ error: 'Invalid id' });
    return res.json(await getThread(req.user, req.params.threadId));
  })
);

contractorPhase67Router.post(
  '/messages/:threadId',
  route(async (req, res) => {
    if (!isUuid(req.params.threadId)) return res.status(400).json({ error: 'Invalid id' });
    const input = messageReplySchema.parse(req.body);
    return res.status(201).json({ thread: await replyToThread(req.user, req.params.threadId, input) });
  })
);

contractorPhase67Router.post(
  '/messages/:threadId/read',
  route(async (req, res) => {
    if (!isUuid(req.params.threadId)) return res.status(400).json({ error: 'Invalid id' });
    return res.json(await markThreadRead(req.user, req.params.threadId));
  })
);

contractorPhase67Router.get(
  '/notifications',
  route(async (req, res) => {
    const filters = notificationQuerySchema.parse(req.query);
    const [{ items, total }, unreadCount] = await Promise.all([
      listNotifications(prisma, req.user.id, filters),
      unreadNotificationCount(prisma, req.user.id),
    ]);
    return res.json({
      items: items.map((item) => toNotification(item, 'contractor')),
      unreadCount,
      pagination: paginationMeta(filters.page, filters.limit, total),
    });
  })
);

contractorPhase67Router.post(
  '/notifications/:id/read',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const record = await markNotificationRead(prisma, req.user.id, req.params.id);
    if (!record) return res.status(404).json({ error: 'Notification not found' });
    return res.json({ notification: toNotification(record, 'contractor') });
  })
);

contractorPhase67Router.post(
  '/notifications/read-all',
  route(async (req, res) => {
    const result = await markAllNotificationsRead(prisma, req.user.id);
    return res.json({ marked: result.count });
  })
);

contractorPhase67Router.get(
  '/notifications/preferences',
  route(async (req, res) => {
    const preferences = await getPreferences(prisma, req.user.id);
    if (!preferences) return res.status(404).json({ error: 'Account not found' });
    return res.json({ preferences });
  })
);

contractorPhase67Router.put(
  '/notifications/preferences',
  route(async (req, res) => {
    const input = notificationPreferencesSchema.parse(req.body);
    const updated = await updatePreferences(prisma, req.user.id, input);
    return res.json({ preferences: normalizePreferences(updated.notificationPrefs) });
  })
);
