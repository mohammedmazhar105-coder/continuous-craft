import { Router } from 'express';
import { z } from 'zod';
import { publicReviews } from '../services/phase67/reviews.js';

export const publicPhase67Router = Router();

publicPhase67Router.get(
  '/contractors/:id/reviews',
  (req, res, next) => {
    if (!z.string().uuid().safeParse(req.params.id).success) {
      return res.status(400).json({ error: 'Invalid id' });
    }
    return publicReviews(req.params.id)
      .then((result) => res.json(result))
      .catch(next);
  }
);
