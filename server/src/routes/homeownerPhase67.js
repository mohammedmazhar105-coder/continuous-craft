import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireHomeowner } from '../middleware/auth.js';
import {
  messageCreateSchema,
  messageReplySchema,
  notificationPreferencesSchema,
  notificationQuerySchema,
  paginationMeta,
  reviewCreateSchema,
  reviewUpdateSchema,
} from '../validation.phase67.js';
import {
  homeownerDashboard,
  homeownerProjectDetail,
} from '../services/phase67/dashboard.js';
import {
  getThread,
  listThreads,
  createThread,
  markThreadRead,
  removeSavedContractor,
  replyToThread,
  listSavedContractors,
  saveContractor,
} from '../services/phase67/communication.js';
import {
  createReview,
  eligibleReviewProjects,
  listReviews,
  updateReview,
} from '../services/phase67/reviews.js';
import { homeownerFees, homeownerPayments } from '../services/phase67/payments.js';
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

export const homeownerPhase67Router = Router();

homeownerPhase67Router.use(requireHomeowner);

const isUuid = (value) => z.string().uuid().safeParse(value).success;
const badId = (res) => res.status(400).json({ error: 'Invalid id' });
const route = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);

homeownerPhase67Router.get(
  '/dashboard',
  route(async (req, res) => res.json(await homeownerDashboard(req.user)))
);

homeownerPhase67Router.get(
  '/projects/:id/detail',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    return res.json(await homeownerProjectDetail(req.user, req.params.id));
  })
);

homeownerPhase67Router.get(
  '/payments',
  route(async (req, res) => res.json({ payments: await homeownerPayments(req.user) }))
);

homeownerPhase67Router.get(
  '/fees',
  route(async (req, res) => res.json({ fees: await homeownerFees(req.user) }))
);

homeownerPhase67Router.get(
  '/saved-contractors',
  route(async (req, res) =>
    res.json({ contractors: await listSavedContractors(req.user) })
  )
);

homeownerPhase67Router.post(
  '/saved-contractors/:contractorId',
  route(async (req, res) => {
    if (!isUuid(req.params.contractorId)) return badId(res);
    return res.json({ contractor: await saveContractor(req.user, req.params.contractorId) });
  })
);

homeownerPhase67Router.delete(
  '/saved-contractors/:contractorId',
  route(async (req, res) => {
    if (!isUuid(req.params.contractorId)) return badId(res);
    return res.json(await removeSavedContractor(req.user, req.params.contractorId));
  })
);

homeownerPhase67Router.get(
  '/messages',
  route(async (req, res) => res.json({ threads: await listThreads(req.user) }))
);

homeownerPhase67Router.post(
  '/messages',
  route(async (req, res) => {
    const input = messageCreateSchema.parse(req.body);
    return res.status(201).json({ thread: await createThread(req.user, input) });
  })
);

homeownerPhase67Router.get(
  '/messages/:threadId',
  route(async (req, res) => {
    if (!isUuid(req.params.threadId)) return badId(res);
    return res.json(await getThread(req.user, req.params.threadId));
  })
);

homeownerPhase67Router.post(
  '/messages/:threadId',
  route(async (req, res) => {
    if (!isUuid(req.params.threadId)) return badId(res);
    const input = messageReplySchema.parse(req.body);
    return res.status(201).json({ thread: await replyToThread(req.user, req.params.threadId, input) });
  })
);

homeownerPhase67Router.post(
  '/messages/:threadId/read',
  route(async (req, res) => {
    if (!isUuid(req.params.threadId)) return badId(res);
    return res.json(await markThreadRead(req.user, req.params.threadId));
  })
);

homeownerPhase67Router.get(
  '/notifications',
  route(async (req, res) => {
    const filters = notificationQuerySchema.parse(req.query);
    const [{ items, total }, unreadCount] = await Promise.all([
      listNotifications(prisma, req.user.id, filters),
      unreadNotificationCount(prisma, req.user.id),
    ]);
    return res.json({
      items: items.map((item) => toNotification(item, 'homeowner')),
      unreadCount,
      pagination: paginationMeta(filters.page, filters.limit, total),
    });
  })
);

homeownerPhase67Router.post(
  '/notifications/:id/read',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const record = await markNotificationRead(prisma, req.user.id, req.params.id);
    if (!record) return res.status(404).json({ error: 'Notification not found' });
    return res.json({ notification: toNotification(record, 'homeowner') });
  })
);

homeownerPhase67Router.post(
  '/notifications/read-all',
  route(async (req, res) => {
    const result = await markAllNotificationsRead(prisma, req.user.id);
    return res.json({ marked: result.count });
  })
);

homeownerPhase67Router.get(
  '/notifications/preferences',
  route(async (req, res) => {
    const preferences = await getPreferences(prisma, req.user.id);
    if (!preferences) return res.status(404).json({ error: 'Account not found' });
    return res.json({ preferences });
  })
);

homeownerPhase67Router.put(
  '/notifications/preferences',
  route(async (req, res) => {
    const input = notificationPreferencesSchema.parse(req.body);
    const updated = await updatePreferences(prisma, req.user.id, input);
    return res.json({ preferences: normalizePreferences(updated.notificationPrefs) });
  })
);

homeownerPhase67Router.get(
  '/reviews/eligible',
  route(async (req, res) => res.json({ projects: await eligibleReviewProjects(req.user) }))
);

homeownerPhase67Router.get(
  '/reviews',
  route(async (req, res) => res.json({ reviews: await listReviews(req.user) }))
);

homeownerPhase67Router.post(
  '/reviews',
  route(async (req, res) => {
    const input = reviewCreateSchema.parse(req.body);
    return res.status(201).json({ review: await createReview(req.user, input) });
  })
);

homeownerPhase67Router.put(
  '/reviews/:id',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const input = reviewUpdateSchema.parse(req.body);
    return res.json({ review: await updateReview(req.user, req.params.id, input) });
  })
);
