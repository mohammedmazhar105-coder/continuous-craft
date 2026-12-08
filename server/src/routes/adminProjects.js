import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../middleware/auth.js';
import { sendPrivateFile } from '../services/privateFiles.js';
import { feeQuerySchema } from '../validation.phase67.js';
import { toFee, toIssue, toProject } from '../serializers.js';
import { listAdminFees } from '../services/phase67/admin.js';
import {
  correctFee,
  getProjectFor,
  listIssuesFor,
  listProjectsFor,
  proofForParty,
  resolveIssue,
  updateProjectStatus,
} from '../services/projectWork.js';

export const adminProjectsRouter = Router();

adminProjectsRouter.use(requireAdmin);

const isUuid = (value) => z.string().uuid().safeParse(value).success;
const badId = (res) => res.status(400).json({ error: 'Invalid id' });

function route(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

adminProjectsRouter.get(
  '/projects',
  route(async (req, res) => {
    const projects = await listProjectsFor(req.user, { allowAdmin: true });
    return res.json({ projects: projects.map(toProject) });
  })
);

adminProjectsRouter.get(
  '/projects/:id',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const project = await getProjectFor(req.user, req.params.id, { allowAdmin: true });
    return res.json({ project: toProject(project) });
  })
);

adminProjectsRouter.post(
  '/projects/:id/status',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const project = await updateProjectStatus(req.user, req.params.id, req.body || {});
    return res.json({ project: toProject(project) });
  })
);

adminProjectsRouter.get(
  '/issues',
  route(async (req, res) => {
    const issues = await listIssuesFor(req.user);
    return res.json({ issues: issues.map(toIssue) });
  })
);

adminProjectsRouter.get(
  '/fees',
  route(async (req, res) => {
    // Phase 7 adds filters and project context while preserving the existing
    // { fees: [...] } response used by Phase 5 clients.
    const filters = feeQuerySchema.parse(req.query);
    const fees = await listAdminFees(req.user, filters);
    return res.json({ fees });
  })
);

adminProjectsRouter.post(
  '/issues/:id/resolve',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const issue = await resolveIssue(req.user, req.params.id, req.body || {});
    return res.json({ issue: toIssue(issue) });
  })
);

adminProjectsRouter.post(
  '/fees/:id/correct',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return badId(res);
    const fee = await correctFee(req.user, req.params.id, req.body || {});
    return res.status(201).json({ fee: toFee(fee) });
  })
);

adminProjectsRouter.get(
  '/milestones/:id/proof/:proofId',
  route(async (req, res, next) => {
    if (!isUuid(req.params.id) || !isUuid(req.params.proofId)) return badId(res);
    const proof = await proofForParty(req.user, req.params.id, req.params.proofId);
    return sendPrivateFile(res, next, proof, () =>
      res.status(404).json({ error: 'Proof not found' })
    );
  })
);
