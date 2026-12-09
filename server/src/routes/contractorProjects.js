import { Router } from 'express';
import { z } from 'zod';
import { requireContractor } from '../middleware/auth.js';
import { sendPrivateFile } from '../services/privateFiles.js';
import { toIssue, toLedgerEntry, toMilestone, toMilestoneProof, toProject } from '../serializers.js';
import {
  getProjectFor,
  listIssuesFor,
  listProjectsFor,
  proofForParty,
  raiseIssue,
  startMilestone,
  submitMilestone,
  submitMilestoneProof,
} from '../services/projectWork.js';
import { listProjectLedger } from '../services/paymentFlow.js';
import { uploadMiddleware } from '../services/upload.js';

export const contractorProjectsRouter = Router();

contractorProjectsRouter.use(requireContractor);

const isUuid = (value) => z.string().uuid().safeParse(value).success;
const badId = (res) => res.status(400).json({ error: 'Invalid id' });

function route(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

contractorProjectsRouter.get(
  '/projects',
  route(async (req, res) => {
    const projects = await listProjectsFor(req.user);
    return res.json({ projects: projects.map(toProject) });
  })
);

contractorProjectsRouter.get(
  '/projects/:id',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const project = await getProjectFor(req.user, req.params.id);
    return res.json({ project: toProject(project) });
  })
);

contractorProjectsRouter.get(
  '/projects/:id/ledger',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const entries = await listProjectLedger(req.user, req.params.id);
    return res.json({ entries: entries.map(toLedgerEntry) });
  })
);

contractorProjectsRouter.post(
  '/milestones/:id/start',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const milestone = await startMilestone(req.user, req.params.id, req.body || {});
    return res.json({ milestone: toMilestone(milestone) });
  })
);

contractorProjectsRouter.post(
  '/milestones/:id/submit',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const milestone = await submitMilestone(req.user, req.params.id, req.body || {});
    return res.json({ milestone: toMilestone(milestone) });
  })
);

contractorProjectsRouter.post(
  '/milestones/:id/proof',
  uploadMiddleware,
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const proof = await submitMilestoneProof(req.user, req.params.id, req.file, req.body || {});
    return res.status(201).json({ proof: toMilestoneProof(proof) });
  })
);

contractorProjectsRouter.post(
  '/projects/:id/issues',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const issue = await raiseIssue(req.user, req.params.id, req.body || {});
    return res.status(201).json({ issue: toIssue(issue) });
  })
);

contractorProjectsRouter.get(
  '/issues',
  route(async (req, res) => {
    const issues = await listIssuesFor(req.user);
    return res.json({ issues: issues.map(toIssue) });
  })
);

contractorProjectsRouter.get(
  '/milestones/:id/proof/:proofId',
  route(async (req, res, next) => {
    if (!isUuid(req.params.id) || !isUuid(req.params.proofId)) return badId(res);
    const proof = await proofForParty(req.user, req.params.id, req.params.proofId);
    return sendPrivateFile(res, next, proof, () =>
      res.status(404).json({ error: 'Proof not found' })
    );
  })
);
