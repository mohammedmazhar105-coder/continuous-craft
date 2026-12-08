import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { sendPrivateFile } from '../services/privateFiles.js';

export const briefPhotoRouter = Router();

const isUuid = (value) => z.string().uuid().safeParse(value).success;
const notFound = (res) => res.status(404).json({ error: 'Photo not found' });

// Brief photos are private. Only the owning homeowner, a contractor invited to
// that specific brief, or an administrator may stream the file. There is no
// public URL and the storage path never leaves the server.
briefPhotoRouter.get('/:briefId/photos/:photoId/file', requireAuth, async (req, res, next) => {
  try {
    if (!isUuid(req.params.briefId) || !isUuid(req.params.photoId)) return notFound(res);

    const photo = await prisma.briefPhoto.findFirst({
      where: { id: req.params.photoId, briefId: req.params.briefId },
      include: { brief: { select: { homeownerId: true } } },
    });
    if (!photo) return notFound(res);

    let allowed =
      req.user.role === 'admin' || photo.brief.homeownerId === req.user.id;

    if (!allowed && req.user.role === 'contractor') {
      const profile = await prisma.contractorProfile.findUnique({
        where: { userId: req.user.id },
        select: { id: true },
      });
      if (profile) {
        const invitation = await prisma.briefInvitation.findFirst({
          where: { briefId: photo.briefId, contractorId: profile.id },
          select: { id: true },
        });
        allowed = Boolean(invitation);
      }
    }

    if (!allowed) return notFound(res);

    return sendPrivateFile(res, next, photo, () => notFound(res));
  } catch (error) {
    return next(error);
  }
});
