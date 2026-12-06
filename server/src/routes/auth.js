import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { prisma } from '../db.js';
import {
  changePasswordSchema,
  loginSchema,
  registerSchema,
} from '../validation.js';
import { recordAudit } from '../services/audit.js';
import { platformNotificationDefaults } from '../services/phase67/notifications.js';
import {
  AUTH_COOKIE,
  issueToken,
  requireAuth,
  revokeSession,
} from '../middleware/auth.js';
import {
  clearCsrfCookie,
  clearLoginFailures,
  issueCsrfToken,
  recordLoginFailure,
} from '../middleware/security.js';

export const authRouter = Router();

// A real cost-12 hash is used for missing/inactive identities so login work is
// comparable regardless of whether the account exists.
const DUMMY_PASSWORD_HASH = '$2a$12$fh1MQhdQp8Xc3d4wJgUC..9ZcQK2uKSw/GVWWbLmoBNBpjtw2Y0hS';
const USABLE_ROLES = new Set(['admin', 'contractor', 'homeowner']);

// Password-based homeowner accounts are compatible with the existing local
// auth architecture. No OTP or fake verification flow is introduced.
authRouter.post('/register', async (req, res, next) => {
  try {
    const input = registerSchema.parse(req.body);
    const user = await prisma.user.create({
      data: {
        name: input.name,
        email: input.email,
        phone: input.phone,
        passwordHash: await bcrypt.hash(input.password, 12),
        role: 'homeowner',
        status: 'active',
        notificationPrefs: await platformNotificationDefaults(),
      },
    });

    const sessionJti = await issueToken(res, user);
    await issueCsrfToken(res, { sessionJti });
    return res.status(201).json({ email: user.email, name: user.name, role: user.role });
  } catch (error) {
    return next(error);
  }
});

authRouter.post('/login', async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      // Malformed attempts are counted but keep the existing generic 400
      // validation contract; this says nothing about whether an account exists.
      await recordLoginFailure(req);
      return next(parsed.error);
    }

    const { email, password } = parsed.data;
    const user = await prisma.user.findUnique({ where: { email } });
    const usable = Boolean(
      user && USABLE_ROLES.has(user.role) && user.status === 'active'
    );
    const matches = await bcrypt.compare(password, usable ? user.passwordHash : DUMMY_PASSWORD_HASH);
    if (!usable || !matches) {
      await recordLoginFailure(req);
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    await clearLoginFailures(req);
    const sessionJti = await issueToken(res, user);
    await issueCsrfToken(res, { sessionJti });
    return res.json({
      email: user.email,
      name: user.name || null,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    });
  } catch (error) {
    return next(error);
  }
});

authRouter.post('/logout', async (req, res, next) => {
  try {
    await revokeSession(req);
    res.clearCookie(AUTH_COOKIE, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: config.isProduction,
    });
    clearCsrfCookie(res);
    return res.json({ ok: true });
  } catch (error) {
    return next(error);
  }
});

authRouter.get('/me', requireAuth, (req, res) => {
  return res.json({
    email: req.user.email,
    name: req.user.name || null,
    phone: req.user.phone || '',
    role: req.user.role,
    id: req.user.id,
    mustChangePassword: Boolean(req.user.mustChangePassword),
  });
});

authRouter.post('/change-password', requireAuth, async (req, res, next) => {
  try {
    const input = changePasswordSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user) return res.status(404).json({ error: 'Account not found' });

    const matches = await bcrypt.compare(input.currentPassword, user.passwordHash);
    if (!matches) return res.status(401).json({ error: 'Current password is incorrect' });

    const passwordHash = await bcrypt.hash(input.newPassword, 12);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, mustChangePassword: false },
      });
      // Keep the current session usable but revoke every other one.
      await tx.authSession.updateMany({
        where: { userId: user.id, jti: { not: req.user.jti }, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await recordAudit(tx, {
        actor: { id: req.user.id, role: req.user.role, email: req.user.email },
        action: 'user.password_changed',
        targetType: 'user',
        targetId: user.id,
        before: { mustChangePassword: Boolean(user.mustChangePassword) },
        after: { mustChangePassword: false },
      });
    });

    return res.json({ ok: true, mustChangePassword: false });
  } catch (error) {
    return next(error);
  }
});
