import { Router } from 'express';
import { z } from 'zod';
import { requireContractor } from '../middleware/auth.js';
import { prisma } from '../db.js';
import { toAgreement } from '../serializers.js';
import { agreementPdfBuffer } from '../services/agreementPdf.js';

export const contractorAgreementPdfRouter = Router();
contractorAgreementPdfRouter.use(requireContractor);

const isUuid = (value) => z.string().uuid().safeParse(value).success;
const badId = (res) => res.status(400).json({ error: 'Invalid id' });

contractorAgreementPdfRouter.get('/agreements/:id/pdf', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return badId(res);
    const agreement = await prisma.agreement.findFirst({
      where: { id: req.params.id, contractorId: req.user.id },
    });
    if (!agreement) return res.status(404).json({ error: 'Agreement not found' });
    const buf = agreementPdfBuffer(toAgreement(agreement));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="agreement-${agreement.id}-v${agreement.version}.pdf"`);
    return res.status(200).send(buf);
  } catch (e) {
    return next(e);
  }
});
