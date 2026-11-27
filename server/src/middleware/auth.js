import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { prisma } from '../db.js';

export const AUTH_COOKIE = 'cc_token';

// Kept as an alias so existing browser cookies remain valid during this phase.
export const ADMIN_COOKIE = AUTH_COOKIE;

async function readUser(req, res) {
  const token = req.cookies?.[AUTH_COOKIE];
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return null;
  }

  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    res.status(401).json({ error: 'Invalid or expired session' });
    return null;
  }
  if (!payload?.sub) {
    res.status(401).json({ error: 'Invalid or expired session' });
    return null;
  }

  // JWT claims are never trusted for account status. Revalidate the identity
  // and status on every authenticated request.
  const user = await prisma.user.findUnique({
    where: { id: String(payload.sub) },
    select: { id: true, email: true, role: true, status: true },
  });
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired session' });
    return null;
  }
  if (user.status === 'suspended') {
    const error = new Error('Account suspended');
    error.status = 403;
    throw error;
  }
  return { id: user.id, email: user.email, role: user.role };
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

export function issueToken(res, user) {
  const token = jwt.sign(
    { sub: String(user.id), email: user.email, role: user.role },
    config.jwtSecret,
    { expiresIn: '8h' }
  );

  res.cookie(AUTH_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProduction,
    maxAge: 8 * 60 * 60 * 1000,
    path: '/',
  });
}
