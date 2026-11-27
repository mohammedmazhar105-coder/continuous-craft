import { Router } from 'express';
import { z } from 'zod';
import { requireContractor } from '../middleware/auth.js';
import { paymentConfirmationSchema } from '../validation.phase67.js';
import { confirmPayment, contractorPayments } from '../services/phase67/payments.js';

export const contractorPhase67Router = Router();

contractorPhase67Router.use(requireContractor);

const isUuid = (value) => z.string().uuid().safeParse(value).success;
const route = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);

contractorPhase67Router.get(
  '/payments',
  route(async (req, res) => res.json({ payments: await contractorPayments(req.user) }))
);

contractorPhase67Router.post(
  '/payments/:id/confirm',
  route(async (req, res) => {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const input = paymentConfirmationSchema.parse(req.body || {});
    return res.json(await confirmPayment(req.user, req.params.id, input));
  })
);
