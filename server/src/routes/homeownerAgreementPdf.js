import { Router } from 'express';
import { requireHomeowner } from '../middleware/auth.js';
import { prisma } from '../db.js';
import { toAgreement } from '../serializers.js';
import { agreementPdfBuffer } from '../services/agreementPdf.js';

export const homeownerAgreementPdfRouter = Router();
homeownerAgreementPdfRouter.use(requireHomeowner);

homeownerAgreementPdfRouter.get('/agreements/:id/pdf', async (req, res, next) => {
  try {
    const agreement = await prisma.agreement.findFirst({ where: { id: req.params.id, homeownerId: req.user.id } });
    if (!agreement) return res.status(404).json({ error: 'Agreement not found' });
    const buf = agreementPdfBuffer(toAgreement(agreement));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="agreement-${agreement.id}-v${agreement.version}.pdf"`);
    return res.status(200).send(buf);
  } catch (e) { return next(e); }
});