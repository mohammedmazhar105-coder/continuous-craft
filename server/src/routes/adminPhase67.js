import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../middleware/auth.js';
import {
  auditQuerySchema,
  feeQuerySchema,
  issueAssignSchema,
  issueDecisionSchema,
  paymentQuerySchema,
  reportQuerySchema,
  resetPasswordSchema,
  reviewModerationSchema,
  reviewQuerySchema,
  settingsUpdateSchema,
  userQuerySchema,
  userStatusSchema,
  udyamCheckSchema,
  verificationDecisionSchema,
  verificationQuerySchema,
} from '../validation.phase67.js';
import {
  adminDashboard,
  assignIssue,
  auditLogs,
  changeUserStatus,
  decideIssue,
  decideVerification,
  getSettings,
  getUser,
  listAdminFees,
  listUsers,
  resetUserPassword,
  setUdyamCheck,
  updateSettings,
  verificationHistory,
  verificationQueue,
  adminReport,
} from '../services/phase67/admin.js';
import { adminPayments } from '../services/phase67/payments.js';
import { adminProjectDetail } from '../services/phase67/dashboard.js';
import { adminReviewQueue, moderateReview } from '../services/phase67/reviews.js';

export const adminPhase67Router = Router();

adminPhase67Router.use(requireAdmin);

const isUuid = (value) => z.string().uuid().safeParse(value).success;
const badId = (res) => res.status(400).json({ error: 'Invalid id' });
const route = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);

adminPhase67Router.get(
  '/dashboard',
  route(async (req, res) => res.json(await adminDashboard(req.user)))
);

adminPhase67Router.get(
  '/users',
  route(async (req, res) => {
    const filters = userQuerySchema.parse(req.query);
    return res.json(await listUsers(req.user, filters));
  })
);

adminPhase67Router.get(
  '/users/:id',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    return res.json({ user: await getUser(req.user, req.params.id) });
  })
);

adminPhase67Router.post(
  '/users/:id/status',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const input = userStatusSchema.parse(req.body);
    return res.json({ user: await changeUserStatus(req.user, req.params.id, input) });
  })
);

adminPhase67Router.post(
  '/users/:id/reset-password',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const input = resetPasswordSchema.parse(req.body || {});
    return res.json(await resetUserPassword(req.user, req.params.id, input));
  })
);

adminPhase67Router.get(
  '/verification/contractors',
  route(async (req, res) => {
    const filters = verificationQuerySchema.parse(req.query);
    return res.json({ contractors: await verificationQueue(req.user, filters) });
  })
);

adminPhase67Router.post(
  '/verification/contractors/:id',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const input = verificationDecisionSchema.parse(req.body);
    return res.json(await decideVerification(req.user, req.params.id, input));
  })
);

adminPhase67Router.post(
  '/verification/contractors/:id/udyam-check',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const input = udyamCheckSchema.parse(req.body);
    return res.json({ contractor: await setUdyamCheck(req.user, req.params.id, input) });
  })
);

adminPhase67Router.get(
  '/verification/:contractorId/history',
  route(async (req, res) => {
    if (!isUuid(req.params.contractorId)) return badId(res);
    return res.json(await verificationHistory(req.user, req.params.contractorId));
  })
);

adminPhase67Router.get(
  '/projects/:id/detail',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    return res.json(await adminProjectDetail(req.user, req.params.id));
  })
);

adminPhase67Router.get(
  '/payments',
  route(async (req, res) => {
    const filters = paymentQuerySchema.parse(req.query);
    return res.json({ payments: await adminPayments(filters) });
  })
);

adminPhase67Router.get(
  '/fees',
  route(async (req, res) => {
    const filters = feeQuerySchema.parse(req.query);
    return res.json({ fees: await listAdminFees(req.user, filters) });
  })
);

adminPhase67Router.post(
  '/issues/:id/assign',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const input = issueAssignSchema.parse(req.body);
    return res.json({ issue: await assignIssue(req.user, req.params.id, input) });
  })
);

adminPhase67Router.post(
  '/issues/:id/decision',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const input = issueDecisionSchema.parse(req.body);
    return res.json({ issue: await decideIssue(req.user, req.params.id, input) });
  })
);

adminPhase67Router.get(
  '/reviews',
  route(async (req, res) => {
    const filters = reviewQuerySchema.parse(req.query);
    return res.json({ reviews: await adminReviewQueue(req.user, filters) });
  })
);

adminPhase67Router.post(
  '/reviews/:id/decision',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const input = reviewModerationSchema.parse(req.body);
    return res.json({ review: await moderateReview(req.user, req.params.id, input) });
  })
);

adminPhase67Router.get(
  '/settings',
  route(async (req, res) => res.json({ settings: await getSettings(req.user) }))
);

adminPhase67Router.put(
  '/settings',
  route(async (req, res) => {
    const input = settingsUpdateSchema.parse(req.body);
    return res.json({ settings: await updateSettings(req.user, input) });
  })
);

adminPhase67Router.get(
  '/audit-logs',
  route(async (req, res) => {
    const filters = auditQuerySchema.parse(req.query);
    const result = await auditLogs(req.user, filters);
    return res.json({
      auditLogs: result.items,
      items: result.items,
      pagination: result.pagination,
    });
  })
);

adminPhase67Router.get(
  '/reports',
  route(async (req, res) => {
    const input = reportQuerySchema.parse(req.query);
    return res.json(await adminReport(req.user, input));
  })
);
