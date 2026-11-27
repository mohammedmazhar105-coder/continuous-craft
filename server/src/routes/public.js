import { Router } from 'express';
import { z } from 'zod';
import {
  findPublicContractor,
  findPublicContractors,
  findPublicPackages,
  findPublicPhotos,
  toPublicContractor,
  toPublicPackage,
  toPublicPhoto,
} from '../serializers.js';

export const publicRouter = Router();

const isUuid = (value) => z.string().uuid().safeParse(value).success;

publicRouter.get('/contractors', async (_req, res, next) => {
  try {
    const contractors = await findPublicContractors();
    return res.json({ contractors: contractors.map(toPublicContractor) });
  } catch (error) {
    return next(error);
  }
});

publicRouter.get('/contractors/:id', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const contractor = await findPublicContractor(req.params.id);
    if (!contractor) return res.status(404).json({ error: 'Contractor not found' });
    return res.json({ contractor: toPublicContractor(contractor) });
  } catch (error) {
    return next(error);
  }
});

publicRouter.get('/contractors/:id/packages', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const contractor = await findPublicContractor(req.params.id);
    if (!contractor) return res.status(404).json({ error: 'Contractor not found' });
    const packages = await findPublicPackages(req.params.id);
    return res.json({ packages: packages.map(toPublicPackage) });
  } catch (error) {
    return next(error);
  }
});

publicRouter.get('/contractors/:id/photos', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const contractor = await findPublicContractor(req.params.id);
    if (!contractor) return res.status(404).json({ error: 'Contractor not found' });
    const photos = await findPublicPhotos(req.params.id);
    return res.json({ photos: photos.map(toPublicPhoto) });
  } catch (error) {
    return next(error);
  }
});
