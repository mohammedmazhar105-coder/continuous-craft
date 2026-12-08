import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import path from 'node:path';
import { prisma } from '../db.js';
import { APPROVAL_MODELS, APPROVAL_STATUSES } from '../constants.js';
import { requireAdmin } from '../middleware/auth.js';
import { writeThrottle } from '../middleware/security.js';
import {
  contractorCreateSchema,
  contractorUpdateSchema,
  contractorUserSchema,
  packageSchema,
  photoUploadSchema,
  decisionSchema,
} from '../validation.js';
import {
  toAdminContractor,
  toAdminPackage,
  toAdminPhoto,
  toAdminQuote,
} from '../serializers.js';
import {
  applyDecision,
  approvalQueueItem,
  isApprovalStatus,
  statusHistory,
  submitForApproval,
  writeHistory,
} from '../services/approval.js';
import { saveUploadAndCommit, uploadMiddleware } from '../services/upload.js';
import { platformNotificationDefaults } from '../services/phase67/notifications.js';
import { udyamCheckReset } from '../services/udyam.js';

export const adminRouter = Router();

adminRouter.use(requireAdmin);
adminRouter.use(writeThrottle);

const isUuid = (value) => z.string().uuid().safeParse(value).success;

function badId(res) {
  return res.status(400).json({ error: 'Invalid id' });
}

function toAdminDto(type, record) {
  if (type === 'contractor') return toAdminContractor(record);
  if (type === 'package') return toAdminPackage(record);
  if (type === 'quote') return toAdminQuote(record);
  return toAdminPhoto(record);
}

function delegate(type) {
  const name = APPROVAL_MODELS[type];
  return name ? prisma[name] : null;
}

// ---------------------------------------------------------------------------
// Contractors
// ---------------------------------------------------------------------------

adminRouter.get('/contractors', async (_req, res, next) => {
  try {
    const contractors = await prisma.contractorProfile.findMany({ orderBy: { createdAt: 'desc' } });
    return res.json({ contractors: contractors.map(toAdminContractor) });
  } catch (error) {
    return next(error);
  }
});

adminRouter.get('/contractors/:id', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return badId(res);
    const contractor = await prisma.contractorProfile.findUnique({ where: { id: req.params.id } });
    if (!contractor) return res.status(404).json({ error: 'Contractor not found' });
    return res.json({ contractor: toAdminContractor(contractor) });
  } catch (error) {
    return next(error);
  }
});

adminRouter.post('/contractors', async (req, res, next) => {
  try {
    const { saveAsDraft, ...fields } = contractorCreateSchema.parse(req.body);
    const status = saveAsDraft ? 'draft' : 'pending';

    const contractor = await prisma.$transaction(async (tx) => {
      const created = await tx.contractorProfile.create({
        data: {
          ...fields,
          createdById: req.user.id,
          updatedById: req.user.id,
          approvalStatus: status,
          submittedAt: saveAsDraft ? null : new Date(),
        },
      });
      await writeHistory(tx, {
        entityType: 'contractor',
        entityId: created.id,
        from: null,
        to: status,
        actor: req.user,
        reason: saveAsDraft ? 'Saved as draft' : 'Submitted for approval',
      });
      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          action: 'contractor.create',
          targetType: 'contractor',
          targetId: created.id,
          after: { businessName: created.businessName, approvalStatus: status },
        },
      });
      return created;
    });

    return res.status(201).json({ contractor: toAdminContractor(contractor) });
  } catch (error) {
    return next(error);
  }
});

adminRouter.put('/contractors/:id', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return badId(res);
    const { saveAsDraft, ...fields } = contractorUpdateSchema.parse(req.body);
    const existing = await prisma.contractorProfile.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Contractor not found' });

    const updated = await submitForApproval('contractor', req.params.id, req.user, {
      asDraft: saveAsDraft,
      extra: { ...fields, ...udyamCheckReset(existing, fields), updatedById: req.user.id },
    });
    return res.json({ contractor: toAdminContractor(updated) });
  } catch (error) {
    return next(error);
  }
});

adminRouter.post('/contractor-users', async (req, res, next) => {
  try {
    const data = contractorUserSchema.parse(req.body);
    const contractor = await prisma.contractorProfile.findUnique({ where: { id: data.contractorId } });
    if (!contractor) return res.status(404).json({ error: 'Contractor not found' });
    if (contractor.userId) {
      return res.status(409).json({ error: 'This contractor already has a login' });
    }

    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email: data.email,
          phone: contractor.phone || null,
          passwordHash: await bcrypt.hash(data.password, 12),
          role: 'contractor',
          status: 'active',
          name: data.name || null,
          notificationPrefs: await platformNotificationDefaults(tx),
        },
      });
      await tx.contractorProfile.update({
        where: { id: contractor.id },
        data: { userId: created.id, updatedById: req.user.id },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          action: 'contractor.login.create',
          targetType: 'contractor',
          targetId: contractor.id,
          after: { email: created.email },
        },
      });
      return created;
    });

    return res.status(201).json({ user: { id: user.id, email: user.email, role: user.role } });
  } catch (error) {
    return next(error);
  }
});

// ---------------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------------

adminRouter.post('/contractors/:id/photos', uploadMiddleware, async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return badId(res);
    const data = photoUploadSchema.parse(req.body || {});
    const contractor = await prisma.contractorProfile.findUnique({ where: { id: req.params.id } });
    if (!contractor) return res.status(404).json({ error: 'Contractor not found' });

    const isPrivate = data.kind === 'id';

    const photo = await saveUploadAndCommit(req.file, { isPrivate }, (saved) =>
      prisma.$transaction(async (tx) => {
        const created = await tx.portfolioItem.create({
          data: {
            contractorId: contractor.id,
            kind: data.kind,
            url: saved.url,
            storagePath: saved.storagePath,
            mimeType: saved.mimeType,
            size: saved.size,
            caption: data.caption,
            uploadedById: req.user.id,
            approvalStatus: 'pending',
            submittedAt: new Date(),
          },
        });
        if (isPrivate) {
          await tx.contractorProfile.update({
            where: { id: contractor.id },
            data: { idProofUrl: path.basename(saved.storagePath), updatedById: req.user.id },
          });
        }
        await writeHistory(tx, {
          entityType: 'photo',
          entityId: created.id,
          from: null,
          to: 'pending',
          actor: req.user,
          reason: 'Photo submitted for approval',
        });
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'photo.upload',
            targetType: 'photo',
            targetId: created.id,
            after: { contractorId: contractor.id, kind: data.kind },
          },
        });
        return created;
      })
    );

    return res.status(201).json({ photo: toAdminPhoto(photo) });
  } catch (error) {
    return next(error);
  }
});

adminRouter.get('/contractors/:id/photos', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return badId(res);
    const photos = await prisma.portfolioItem.findMany({
      where: { contractorId: req.params.id },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ photos: photos.map(toAdminPhoto) });
  } catch (error) {
    return next(error);
  }
});

// ---------------------------------------------------------------------------
// Packages
// ---------------------------------------------------------------------------

adminRouter.get('/packages', async (req, res, next) => {
  try {
    const contractorId = isUuid(req.query.contractor || '') ? req.query.contractor : undefined;
    const packages = await prisma.package.findMany({
      where: contractorId ? { contractorId } : undefined,
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ packages: packages.map(toAdminPackage) });
  } catch (error) {
    return next(error);
  }
});

adminRouter.post('/packages', async (req, res, next) => {
  try {
    const { saveAsDraft, contractor: contractorId, ...content } = packageSchema.parse(req.body);
    const contractor = await prisma.contractorProfile.findUnique({ where: { id: contractorId } });
    if (!contractor) return res.status(404).json({ error: 'Contractor not found' });

    const status = saveAsDraft ? 'draft' : 'pending';
    const pkg = await prisma.$transaction(async (tx) => {
      const created = await tx.package.create({
        data: {
          ...content,
          contractorId,
          createdById: req.user.id,
          updatedById: req.user.id,
          approvalStatus: status,
          submittedAt: saveAsDraft ? null : new Date(),
        },
      });
      await writeHistory(tx, {
        entityType: 'package',
        entityId: created.id,
        from: null,
        to: status,
        actor: req.user,
        reason: saveAsDraft ? 'Saved as draft' : 'Submitted for approval',
      });
      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          action: 'package.create',
          targetType: 'package',
          targetId: created.id,
          after: { name: created.name, approvalStatus: status },
        },
      });
      return created;
    });

    return res.status(201).json({ package: toAdminPackage(pkg) });
  } catch (error) {
    return next(error);
  }
});

adminRouter.put('/packages/:id', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return badId(res);
    const { saveAsDraft, contractor: contractorId, ...content } = packageSchema.parse(req.body);
    const existing = await prisma.package.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Package not found' });
    const contractor = await prisma.contractorProfile.findUnique({ where: { id: contractorId } });
    if (!contractor) return res.status(404).json({ error: 'Contractor not found' });

    const updated = await submitForApproval('package', req.params.id, req.user, {
      asDraft: saveAsDraft,
      extra: { ...content, contractorId, updatedById: req.user.id },
    });
    return res.json({ package: toAdminPackage(updated) });
  } catch (error) {
    return next(error);
  }
});

// ---------------------------------------------------------------------------
// Approval queue and decisions
// ---------------------------------------------------------------------------

adminRouter.get('/approval-queue', async (req, res, next) => {
  try {
    const requestedType = String(req.query.type || '');
    const types = Object.keys(APPROVAL_MODELS).filter(
      (type) => !requestedType || requestedType === type
    );
    const status = isApprovalStatus(String(req.query.status || ''))
      ? String(req.query.status)
      : 'pending';

    const groups = await Promise.all(
      types.map(async (type) => {
        const model = delegate(type);
        const records = await model.findMany({
          where: { approvalStatus: status },
          orderBy: { submittedAt: 'desc' },
        });
        return records.map((record) => approvalQueueItem(type, record));
      })
    );

    return res.json({ items: groups.flat() });
  } catch (error) {
    return next(error);
  }
});

adminRouter.post('/approvals/:type/:id', async (req, res, next) => {
  try {
    const { type } = req.params;
    if (!APPROVAL_MODELS[type]) return res.status(400).json({ error: 'Invalid item type' });
    if (!isUuid(req.params.id)) return badId(res);

    const { decision, reason } = decisionSchema.parse(req.body);
    const updated = await applyDecision(type, req.params.id, decision, {
      actor: req.user,
      reason,
    });
    if (!updated) return res.status(404).json({ error: 'Item not found' });

    return res.json({ item: toAdminDto(type, updated) });
  } catch (error) {
    if (error.message === 'A rejection reason is required') {
      return res.status(400).json({ error: error.message });
    }
    return next(error);
  }
});

adminRouter.get('/approvals/:type/:id/history', async (req, res, next) => {
  try {
    const { type } = req.params;
    if (!APPROVAL_MODELS[type]) return res.status(400).json({ error: 'Invalid item type' });
    if (!isUuid(req.params.id)) return badId(res);

    return res.json({ history: await statusHistory(type, req.params.id) });
  } catch (error) {
    return next(error);
  }
});
