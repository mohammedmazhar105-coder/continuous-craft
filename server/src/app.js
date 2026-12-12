import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import { ZodError, z } from 'zod';
import { config } from './config.js';
import { prismaErrors } from './db.js';
import { authRouter } from './routes/auth.js';
import { adminRouter } from './routes/admin.js';
import { contractorRouter } from './routes/contractor.js';
import { homeownerRouter } from './routes/homeowner.js';
import { adminWorkRouter } from './routes/adminWork.js';
import { contractorWorkRouter } from './routes/contractorWork.js';
import { adminProjectsRouter } from './routes/adminProjects.js';
import { adminPaymentsRouter } from './routes/adminPayments.js';
import { contractorProjectsRouter } from './routes/contractorProjects.js';
import { contractorTermsRouter } from './routes/contractorTerms.js';
import { homeownerAgreementPdfRouter } from './routes/homeownerAgreementPdf.js';
import { contractorAgreementPdfRouter } from './routes/contractorAgreementPdf.js';
import { homeownerWorkRouter } from './routes/homeownerWork.js';
import { publicRouter } from './routes/public.js';
import { homeownerPhase67Router } from './routes/homeownerPhase67.js';
import { contractorPhase67Router } from './routes/contractorPhase67.js';
import { publicPhase67Router } from './routes/publicPhase67.js';
import { adminPhase67Router } from './routes/adminPhase67.js';
import { briefPhotoRouter } from './routes/briefPhotos.js';
import { UploadError } from './services/upload.js';
import {
  csrfProtection,
  issueCsrfToken,
  loginThrottle,
  privateCacheControl,
  registerThrottle,
  securityHeaders,
} from './middleware/security.js';
import { readSessionJti } from './middleware/auth.js';

export function createApp({ testPaymentWebhook, testPaymentControl } = {}) {
  if (config.isProduction && (testPaymentWebhook || testPaymentControl)) {
    throw new Error('Test payment hooks are not available in production');
  }
  const app = express();

  app.set('trust proxy', config.trustProxy);

  app.use(
    cors({
      origin: config.clientOrigin,
      credentials: true,
    })
  );
  // Optional test-only webhook mount: raw body is required for signature checks.
  if (typeof testPaymentWebhook === 'function') {
    testPaymentWebhook(app);
  }
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(securityHeaders);
  app.use('/api', privateCacheControl);
  app.use(csrfProtection());
  // Optional test-only control mount (after cookie parser, before normal routes).
  if (typeof testPaymentControl === 'function') {
    testPaymentControl(app);
  }
  app.use('/uploads', express.static(config.uploadDir, { fallthrough: true }));

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.get('/api/csrf', async (req, res, next) => {
    try {
      const token = await issueCsrfToken(res, { sessionJti: readSessionJti(req) });
      return res.json({ token });
    } catch (error) {
      return next(error);
    }
  });

  app.use('/api/auth/login', loginThrottle);
  app.use('/api/auth/register', registerThrottle);
  app.use('/api/auth', authRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/admin', adminWorkRouter);
  app.use('/api/admin', adminProjectsRouter);
  app.use('/api/admin', adminPaymentsRouter);
  app.use('/api/contractor', contractorRouter);
  app.use('/api/contractor', contractorWorkRouter);
  app.use('/api/contractor', contractorProjectsRouter);
  app.use('/api/contractor', contractorTermsRouter);
  app.use('/api/homeowner', homeownerRouter);
  app.use('/api/homeowner', homeownerWorkRouter);
  app.use('/api/homeowner', homeownerAgreementPdfRouter);
  app.use('/api/contractor', contractorAgreementPdfRouter);
  app.use('/api/public', publicRouter);
  app.use('/api/homeowner', homeownerPhase67Router);
  app.use('/api/contractor', contractorPhase67Router);
  app.use('/api/public', publicPhase67Router);
  app.use('/api/admin', adminPhase67Router);
  app.use('/api/briefs', briefPhotoRouter);

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  app.use((error, _req, res, _next) => {
    if (error instanceof ZodError) {
      const details = z.flattenError(error);
      const firstMessage =
        details.formErrors[0] || Object.values(details.fieldErrors).flat()[0] || '';
      return res.status(400).json({
        error: 'Invalid request',
        message: firstMessage,
        details,
      });
    }
    if (Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599) {
      const message = error.status === 503
        ? (error.message || 'Service temporarily unavailable.')
        : error.message;
      return res.status(error.status).json({ error: message });
    }
    if (error instanceof UploadError) {
      return res.status(error.status).json({ error: error.message });
    }
    if (error?.name === 'MulterError') {
      return res.status(400).json({ error: error.message });
    }
    if (error instanceof prismaErrors.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        const target = error.meta?.target;
        const fields = Array.isArray(target)
          ? target.map(String)
          : typeof target === 'string'
            ? [target]
            : Object.values(target || {}).flat().map(String);
        const uniqueTargetText = [...fields, String(error?.message || '')].join(' ').toLowerCase();
        const isUpiDuplicate = uniqueTargetText.includes('upiref');
        const isLedgerDuplicate =
          uniqueTargetText.includes('payment_ledger_one_') ||
          (uniqueTargetText.includes('milestoneid') && uniqueTargetText.includes('payment_ledger'));
        const isMilestonePayment = uniqueTargetText.includes('milestoneid');
        return res.status(409).json({
          error: isLedgerDuplicate
            ? 'This money event has already been recorded for this milestone'
            : isMilestonePayment
              ? 'A payment has already been recorded for this milestone'
              : isUpiDuplicate
                ? 'This UPI reference has already been recorded'
                : 'Unable to complete request',
        });
      }
      if (error.code === 'P2025') {
        return res.status(404).json({ error: 'Record not found' });
      }
    }
    if (error?.message === 'A rejection reason is required') {
      return res.status(400).json({ error: error.message });
    }

    console.error(error);
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

export const app = createApp();
