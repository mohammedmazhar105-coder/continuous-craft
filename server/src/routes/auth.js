import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../db.js';
import { loginSchema, registerSchema } from '../validation.js';
import { AUTH_COOKIE, issueToken, requireAuth } from '../middleware/auth.js';
import { clearLoginFailures, recordLoginFailure } from '../middleware/security.js';

export const authRouter = Router();

// Password-based homeowner accounts are compatible with the existing local
// auth architecture. No OTP or fake verification flow is introduced.
authRouter.post('/register', async (req, res, next) => {
  try {
    const input = registerSchema.parse(req.body);
    const user = await prisma.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash: await bcrypt.hash(input.password, 12),
        role: 'homeowner',
        status: 'active',
      },
    });

    issueToken(res, user);
    return res.status(201).json({ email: user.email, name: user.name, role: user.role });
  } catch (error) {
    return next(error);
  }
});

authRouter.post('/login', async (req, res, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email } });

    const usable = user && ['admin', 'contractor', 'homeowner'].includes(user.role) && user.status === 'active';
    if (!usable || !(await bcrypt.compare(password, user.passwordHash))) {
      recordLoginFailure(req);
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    clearLoginFailures(req);
    issueToken(res, user);
    return res.json({ email: user.email, name: user.name || null, role: user.role });
  } catch (error) {
    return next(error);
  }
});

authRouter.post('/logout', (_req, res) => {
  res.clearCookie(AUTH_COOKIE, { path: '/' });
  return res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req, res) => {
  return res.json({ email: req.user.email, role: req.user.role, id: req.user.id });
});
