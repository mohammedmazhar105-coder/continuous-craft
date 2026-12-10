import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../middleware/auth.js';
import { toLedgerEntry, toMilestone } from '../serializers.js';
import {
  decideMilestone,
  fundMilestone,
  ledgerTimelineCsv,
  listAdminLedgerTimeline,
  listPaymentQueues,
  listProjectLedger,
  previewCancellation,
  refundMilestone,
  releaseMilestone,
  settleCancellation,
} from '../services/paymentFlow.js';

export const adminPaymentsRouter = Router();

adminPaymentsRouter.use(requireAdmin);

const isUuid = (value) => z.string().uuid().safeParse(value).success;
const badId = (res) => res.status(400).json({ error: 'Invalid id' });

function route(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

adminPaymentsRouter.get(
  '/payments/queues',
  route(async (req, res) => {
    res.json(await listPaymentQueues(req.user));
  })
);

adminPaymentsRouter.get(
  '/ledger',
  route(async (req, res) => {
    const entries = await listAdminLedgerTimeline(req.user, req.query || {});
    res.json({
      entries: entries.map((entry) => ({
        ...toLedgerEntry(entry),
        recordedBy: entry.recordedBy
          ? { id: entry.recordedBy.id, name: entry.recordedBy.name || '', email: entry.recordedBy.email || '' }
          : null,
        milestoneTitle: entry.milestone?.title || '',
        projectTitle: entry.project?.title || '',
        statusAfter: entry.statusAfter,
      })),
    });
  })
);

adminPaymentsRouter.get(
  '/ledger/export',
  route(async (req, res) => {
    const entries = await listAdminLedgerTimeline(req.user, req.query || {});
    const csv = ledgerTimelineCsv(entries);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="payment-ledger-export.csv"');
    res.send(csv);
  })
);

adminPaymentsRouter.get(
  '/projects/:id/ledger',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const entries = await listProjectLedger(req.user, req.params.id, { allowAdmin: true });
    return res.json({ entries: entries.map(toLedgerEntry) });
  })
);

adminPaymentsRouter.post(
  '/milestones/:id/fund',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const result = await fundMilestone(req.user, req.params.id, req.body || {});
    return res.status(201).json({
      milestone: toMilestone(result.milestone),
      ledgerEntry: toLedgerEntry(result.ledgerEntry),
    });
  })
);

adminPaymentsRouter.post(
  '/milestones/:id/release',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const result = await releaseMilestone(req.user, req.params.id, req.body || {});
    return res.status(201).json({
      milestone: toMilestone(result.milestone),
      ledgerEntries: result.ledgerEntries.map(toLedgerEntry),
    });
  })
);

adminPaymentsRouter.post(
  '/milestones/:id/refund',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const result = await refundMilestone(req.user, req.params.id, req.body || {});
    return res.status(201).json({
      milestone: toMilestone(result.milestone),
      ledgerEntry: toLedgerEntry(result.ledgerEntry),
    });
  })
);

adminPaymentsRouter.post(
  '/milestones/:id/decision',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const result = await decideMilestone(req.user, req.params.id, req.body || {});
    return res.json({
      milestone: toMilestone(result.milestone),
      ledgerEntries: result.ledgerEntries.map(toLedgerEntry),
    });
  })
);

adminPaymentsRouter.post(
  '/projects/:id/cancellation/preview',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    res.json(await previewCancellation(req.user, req.params.id, req.body || {}));
  })
);

adminPaymentsRouter.post(
  '/projects/:id/cancellation/settle',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const result = await settleCancellation(req.user, req.params.id, req.body || {});
    return res.status(201).json({
      ...result,
      ledgerEntries: result.ledgerEntries.map(toLedgerEntry),
    });
  })
);
