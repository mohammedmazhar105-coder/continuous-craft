import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { prisma } from '../db.js';

export const AUTH_COOKIE = 'cc_token';
export const SESSION_LIFETIME_MS = 8 * 60 * 60 * 1000;

// A temporary password must be replaced before any other authenticated action.
// These endpoints remain available so the browser can inspect the session,
// obtain a CSRF token, change the password or sign out.
const PASSWORD_CHANGE_PATHS = new Set([
  '/api/auth/me',
  '/api/auth/change-password',
  '/api/auth/logout',
  '/api/csrf',
  '/api/health',
]);

// Kept as an alias so existing browser cookies remain valid during this phase.
export const ADMIN_COOKIE = AUTH_COOKIE;

function invalidSession(res) {
  res.status(401).json({ error: 'Invalid or expired session' });
  return null;
}

// Used by CSRF and logout before the full authenticated route runs. Signature
// verification is pinned to HS256 so a token header cannot choose its algorithm.
export function readSessionJti(req) {
  const token = req.cookies?.[AUTH_COOKIE];
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
    return typeof payload?.jti === 'string' && payload.jti ? payload.jti : null;
  } catch {
    return null;
  }
}

async function readUser(req, res) {
  const token = req.cookies?.[AUTH_COOKIE];
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return null;
  }

  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
  } catch {
    return invalidSession(res);
  }
  if (!payload?.sub || !payload?.jti) {
    return invalidSession(res);
  }

  // JWT claims are never trusted for identity, role, status or session state.
  const user = await prisma.user.findUnique({
    where: { id: String(payload.sub) },
    select: {
      id: true,
      email: true,
      name: true,
      phone: true,
      role: true,
      status: true,
      mustChangePassword: true,
    },
  });
  if (!user) return invalidSession(res);

  const session = await prisma.authSession.findUnique({
    where: { jti: String(payload.jti) },
    select: { userId: true, expiresAt: true, revokedAt: true },
  });
  if (
    !session
    || session.userId !== user.id
    || session.revokedAt
    || session.expiresAt <= new Date()
  ) {
    return invalidSession(res);
  }

  if (user.status === 'suspended') {
    const error = new Error('Account suspended');
    error.status = 403;
    throw error;
  }
  const pathname = String(req.originalUrl || '').split('?')[0];
  if (user.mustChangePassword && !PASSWORD_CHANGE_PATHS.has(pathname)) {
    res.status(403).json({
      error: 'Password change required before continuing',
      code: 'PASSWORD_CHANGE_REQUIRED',
    });
    return null;
  }
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    phone: user.phone,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
    jti: String(payload.jti),
  };
}

export function requireAuth(req, res, next) {
  Promise.resolve(readUser(req, res))
    .then((user) => {
      if (!user) return undefined;
      req.user = user;
      return next();
    })
    .catch(next);
}

function requireRole(role, message) {
  return (req, res, next) =>
    requireAuth(req, res, (error) => {
      // requireAuth forwards readUser failures into this callback; they must go
      // to Express's error handler rather than being treated as a successful
      // authentication where req.user is not populated.
      if (error) return next(error);
      if (req.user.role !== role) {
        return res.status(403).json({ error: message });
      }
      return next();
    });
}

export const requireAdmin = requireRole('admin', 'Admin access required');
export const requireContractor = requireRole('contractor', 'Contractor access required');
export const requireHomeowner = requireRole('homeowner', 'Homeowner access required');

export async function issueToken(res, user) {
  const jti = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + SESSION_LIFETIME_MS);
  await prisma.authSession.create({
    data: { jti, userId: String(user.id), expiresAt },
  });

  const token = jwt.sign(
    { sub: String(user.id), email: user.email, role: user.role, jti },
    config.jwtSecret,
    { algorithm: 'HS256', expiresIn: '8h' }
  );

  res.cookie(AUTH_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProduction,
    maxAge: SESSION_LIFETIME_MS,
    path: '/',
  });
  return jti;
}

export async function revokeUserSessions(client, userId, exceptJti = null) {
  return client.authSession.updateMany({
    where: {
      userId,
      ...(exceptJti ? { jti: { not: exceptJti } } : {}),
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });
}

export async function revokeSession(req) {
  const jti = readSessionJti(req);
  if (!jti) return false;
  await prisma.authSession.updateMany({
    where: { jti, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return true;
}
