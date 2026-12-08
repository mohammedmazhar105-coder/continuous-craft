import { Router } from 'express';
import { z } from 'zod';
import path from 'node:path';
import { prisma } from '../db.js';
import { requireContractor } from '../middleware/auth.js';
import { writeThrottle } from '../middleware/security.js';
import {
  contractorSelfSchema,
  packageSelfSchema,
  photoUploadSchema,
} from '../validation.js';
import {
  toContractorSelf,
  toAdminPackage,
  toAdminPhoto,
} from '../serializers.js';
import {
  activityHistory,
  submitForApproval,
  writeHistory,
} from '../services/approval.js';
import { saveUploadAndCommit, uploadMiddleware } from '../services/upload.js';
import { udyamCheckReset } from '../services/udyam.js';

export const contractorRouter = Router();

contractorRouter.use(requireContractor);
contractorRouter.use(writeThrottle);

const isUuid = (value) => z.string().uuid().safeParse(value).success;

async function ownProfile(req, res) {
  const profile = await prisma.contractorProfile.findFirst({ where: { userId: req.user.id } });
  if (!profile) {
    res.status(404).json({ error: 'No contractor profile is linked to this account' });
    return null;
  }
  return profile;
}

contractorRouter.get('/me', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return;
    return res.json({ contractor: toContractorSelf(profile) });
  } catch (error) {
    return next(error);
  }
});

contractorRouter.put('/profile', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return;
    const { saveAsDraft, ...fields } = contractorSelfSchema.parse(req.body);

    const updated = await submitForApproval('contractor', profile.id, req.user, {
      asDraft: saveAsDraft,
      extra: { ...fields, ...udyamCheckReset(profile, fields), updatedById: req.user.id },
    });
    return res.json({ contractor: toContractorSelf(updated) });
  } catch (error) {
    return next(error);
  }
});

contractorRouter.get('/packages', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return;
    const packages = await prisma.package.findMany({
      where: { contractorId: profile.id },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ packages: packages.map(toAdminPackage) });
  } catch (error) {
    return next(error);
  }
});

contractorRouter.post('/packages', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return;
    const { saveAsDraft, ...fields } = packageSelfSchema.parse(req.body);
    const status = saveAsDraft ? 'draft' : 'pending';

    const pkg = await prisma.$transaction(async (tx) => {
      const created = await tx.package.create({
        data: {
          ...fields,
          contractorId: profile.id,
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
      return created;
    });

    return res.status(201).json({ package: toAdminPackage(pkg) });
  } catch (error) {
    return next(error);
  }
});

contractorRouter.put('/packages/:id', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return;
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid id' });

    const existing = await prisma.package.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.contractorId !== profile.id) {
      return res.status(404).json({ error: 'Package not found' });
    }
    const { saveAsDraft, ...fields } = packageSelfSchema.parse(req.body);
    const updated = await submitForApproval('package', req.params.id, req.user, {
      asDraft: saveAsDraft,
      extra: { ...fields, updatedById: req.user.id },
    });
    return res.json({ package: toAdminPackage(updated) });
  } catch (error) {
    return next(error);
  }
});

contractorRouter.get('/packages/:id/history', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return;
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const pkg = await prisma.package.findUnique({ where: { id: req.params.id } });
    if (!pkg || pkg.contractorId !== profile.id) {
      return res.status(404).json({ error: 'Package not found' });
    }
    return res.json({ history: await activityHistory('package', pkg.id) });
  } catch (error) {
    return next(error);
  }
});

contractorRouter.get('/photos', async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return;
    const photos = await prisma.portfolioItem.findMany({
      where: { contractorId: profile.id },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ photos: photos.map(toAdminPhoto) });
  } catch (error) {
    return next(error);
  }
});

contractorRouter.post('/photos', uploadMiddleware, async (req, res, next) => {
  try {
    const profile = await ownProfile(req, res);
    if (!profile) return;
    const data = photoUploadSchema.parse(req.body || {});
    const isPrivate = data.kind === 'id';
    const photo = await saveUploadAndCommit(req.file, { isPrivate }, (saved) =>
      prisma.$transaction(async (tx) => {
        const created = await tx.portfolioItem.create({
          data: {
            contractorId: profile.id,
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
            where: { id: profile.id },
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
        return created;
      })
    );

    return res.status(201).json({ photo: toAdminPhoto(photo) });
  } catch (error) {
    return next(error);
  }
});
