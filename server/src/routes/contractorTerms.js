import { Router } from 'express';
import { requireContractor } from '../middleware/auth.js';
import { acceptContractorPlatformTerms, contractorTermsPdfBuffer, getContractorTermsStatus, CONTRACTOR_PLATFORM_TERMS_VERSION } from '../services/contractorTerms.js';

export const contractorTermsRouter = Router();
contractorTermsRouter.use(requireContractor);

contractorTermsRouter.get('/platform-terms', async (req, res, next) => {
  try {
    const status = await getContractorTermsStatus(req.user.id);
    if (!status) return res.status(404).json({ error: 'Contractor profile not found' });
    return res.json(status);
  } catch (e) { return next(e); }
});

contractorTermsRouter.get('/platform-terms/pdf', async (req, res, next) => {
  try {
    const status = await getContractorTermsStatus(req.user.id);
    if (!status) return res.status(404).json({ error: 'Contractor profile not found' });
    const buf = contractorTermsPdfBuffer(status);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="contractor-platform-terms-${status.acceptedVersion || status.version}.pdf"`);
    return res.status(200).send(buf);
  } catch (e) { return next(e); }
});

contractorTermsRouter.post('/platform-terms/accept', async (req, res, next) => {
  try {
    const profile = await acceptContractorPlatformTerms(req.user.id);
    return res.json({
      version: CONTRACTOR_PLATFORM_TERMS_VERSION,
      accepted: true,
      acceptedAt: profile.platformTermsAcceptedAt,
      acceptedVersion: profile.platformTermsVersion,
    });
  } catch (e) { return next(e); }
});