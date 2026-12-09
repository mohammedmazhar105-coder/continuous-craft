import { Router } from 'express';
import { z } from 'zod';
import { requireHomeowner } from '../middleware/auth.js';
import { sendPrivateFile } from '../services/privateFiles.js';
import { toFee, toIssue, toLedgerEntry, toMilestone, toPayment, toProject } from '../serializers.js';
import {
  approveMilestone,
  getProjectFor,
  listIssuesFor,
  listProjectsFor,
  proofForParty,
  raiseIssue,
  recordUpiPayment,
} from '../services/projectWork.js';
import { listProjectLedger } from '../services/paymentFlow.js';

export const homeownerWorkRouter = Router();

homeownerWorkRouter.use(requireHomeowner);

const isUuid = (value) => z.string().uuid().safeParse(value).success;
const badId = (res) => res.status(400).json({ error: 'Invalid id' });

function route(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

homeownerWorkRouter.get(
  '/projects',
  route(async (req, res) => {
    const projects = await listProjectsFor(req.user);
    return res.json({ projects: projects.map(toProject) });
  })
);

homeownerWorkRouter.get(
  '/projects/:id',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const project = await getProjectFor(req.user, req.params.id);
    return res.json({ project: toProject(project) });
  })
);

homeownerWorkRouter.get(
  '/projects/:id/ledger',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const entries = await listProjectLedger(req.user, req.params.id);
    return res.json({ entries: entries.map(toLedgerEntry) });
  })
);

homeownerWorkRouter.post(
  '/milestones/:id/approve',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const milestone = await approveMilestone(req.user, req.params.id, req.body || {});
    return res.json({ milestone: toMilestone(milestone) });
  })
);

homeownerWorkRouter.post(
  '/milestones/:id/payment',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const body = { ...(req.body || {}), milestoneId: req.params.id };
    const result = await recordUpiPayment(req.user, body);
    return res.status(201).json({
      payment: toPayment(result.payment),
      milestone: toMilestone(result.milestone),
      fees: result.fees.map(toFee),
    });
  })
);

homeownerWorkRouter.post(
  '/projects/:id/issues',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const issue = await raiseIssue(req.user, req.params.id, req.body || {});
    return res.status(201).json({ issue: toIssue(issue) });
  })
);

homeownerWorkRouter.get(
  '/issues',
  route(async (req, res) => {
    const issues = await listIssuesFor(req.user);
    return res.json({ issues: issues.map(toIssue) });
  })
);

homeownerWorkRouter.get(
  '/milestones/:id/proof/:proofId',
  route(async (req, res, next) => {
    if (!isUuid(req.params.id) || !isUuid(req.params.proofId)) return badId(res);
    const proof = await proofForParty(req.user, req.params.id, req.params.proofId);
    return sendPrivateFile(res, next, proof, () =>
      res.status(404).json({ error: 'Proof not found' })
    );
  })
);
