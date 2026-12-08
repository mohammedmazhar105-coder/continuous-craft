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

const optionalText = (max) =>
  z.preprocess((value) => (value === '' ? undefined : value), z.string().trim().max(max).optional());

const emptyToUndefined = (value) => (value === '' ? undefined : value);

function toDirectoryContractor(record) {
  return {
    ...toPublicContractor(record),
    packages: (record.previewPackages || []).map(toPublicPackage),
    photos: (record.previewPhotos || []).map(toPublicPhoto),
  };
}

const directoryQuery = z.object({
  q: optionalText(80),
  area: optionalText(80),
  speciality: optionalText(80),
  packageLevel: z.preprocess(
    emptyToUndefined,
    z.enum(['basic', 'standard', 'premium']).optional()
  ),
  verificationLevel: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(3).optional()
  ),
  page: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(10000).default(1)),
  // The serializer clamps to PUBLIC_DIRECTORY_MAX_PAGE_SIZE; this bound only
  // rejects clearly invalid values before the clamp.
  pageSize: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(1000).default(12)),
});

publicRouter.get('/contractors', async (req, res, next) => {
  try {
    const parsed = directoryQuery.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid directory filters' });
    const result = await findPublicContractors(parsed.data);
    return res.json({
      contractors: result.contractors.map(toDirectoryContractor),
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      totalPages: result.totalPages,
      facets: result.facets,
    });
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
