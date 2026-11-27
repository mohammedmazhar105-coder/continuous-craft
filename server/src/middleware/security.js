import crypto from 'node:crypto';
import { config } from '../config.js';

export const CSRF_COOKIE = 'cc_csrf';
export const CSRF_HEADER = 'x-csrf-token';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;
const attempts = new Map();

export function securityHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');

  const scriptSource = config.isProduction ? "'self'" : "'self' 'unsafe-inline'";
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      `script-src ${scriptSource}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ')
  );

  if (config.isProduction) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  return next();
}

export function issueCsrfToken(res) {
  const token = crypto.randomBytes(32).toString('hex');
  res.cookie(CSRF_COOKIE, token, {
    httpOnly: false,
    sameSite: 'lax',
    secure: config.isProduction,
    maxAge: 12 * 60 * 60 * 1000,
    path: '/',
  });
  return token;
}

export function csrfProtection({ enabled = config.csrfEnabled } = {}) {
  return (req, res, next) => {
    if (!enabled || !UNSAFE_METHODS.has(req.method)) return next();

    const cookieToken = req.cookies?.[CSRF_COOKIE];
    const headerToken = req.get?.(CSRF_HEADER) || req.body?._csrf;
    if (!cookieToken || !headerToken || cookieToken !== headerToken) {
      return res.status(403).json({ error: 'CSRF token mismatch' });
    }
    return next();
  };
}

function throttleKey(req) {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : 'unknown';
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  return `${ip}:${email}`;
}

export function loginThrottle(req, res, next) {
  const now = Date.now();
  const key = throttleKey(req);
  const record = attempts.get(key);
  if (record && record.blockedUntil > now) {
    return res.status(429).json({ error: 'Too many login attempts. Try again later.' });
  }
  req.loginThrottleKey = key;
  return next();
}

export function recordLoginFailure(req) {
  if (!req.loginThrottleKey) return;
  const now = Date.now();
  const key = req.loginThrottleKey;
  const existing = attempts.get(key);
  const record = existing
    ? { count: existing.count, blockedUntil: existing.blockedUntil > now ? existing.blockedUntil : 0 }
    : { count: 0, blockedUntil: 0 };
  record.count += 1;
  if (record.count >= MAX_FAILURES) {
    record.blockedUntil = now + WINDOW_MS;
  }
  attempts.set(key, record);
}

export function clearLoginFailures(req) {
  if (req.loginThrottleKey) attempts.delete(req.loginThrottleKey);
}

export function resetLoginThrottle() {
  attempts.clear();
}
