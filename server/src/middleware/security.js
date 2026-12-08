import crypto from 'node:crypto';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { readSessionJti } from './auth.js';

export const CSRF_COOKIE = 'cc_csrf';
export const CSRF_HEADER = 'x-csrf-token';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// Approved Phase 10A policy. ip_email preserves the existing verified
// behaviour; ip is NAT-aware and email stops distributed guessing.
export const THROTTLE_WINDOW_MS = 15 * 60 * 1000;
export const THROTTLE_LIMITS = Object.freeze({
  ip_email: 5,
  ip: 30,
  email: 10,
});

export const REGISTER_THROTTLE_LIMITS = Object.freeze({
  ip: 10,
  email: 5,
});

export const WRITE_THROTTLE_WINDOW_MS = 60 * 1000;
export const WRITE_THROTTLE_LIMITS = Object.freeze({
  ip: 120,
  account: 60,
});

export const GENERIC_THROTTLE_MESSAGE = 'Too many requests. Try again later.';

class ThrottleUnavailableError extends Error {
  constructor(message = 'Authentication temporarily unavailable.') {
    super(message);
    this.name = 'ThrottleUnavailableError';
    this.status = 503;
  }
}

function throttleUnavailable() {
  return new ThrottleUnavailableError();
}

export function hashThrottleSubject(scope, subject, secret = config.rateLimitHmacSecret) {
  return crypto
    .createHmac('sha256', secret)
    .update(`${scope}|${String(subject).trim().toLowerCase()}`)
    .digest('hex');
}

export function throttleKeys(req) {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : 'unknown';
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  return [
    { scope: 'ip_email', subject: `${ip}|${email}`, hash: hashThrottleSubject('ip_email', `${ip}|${email}`) },
    { scope: 'ip', subject: ip, hash: hashThrottleSubject('ip', ip) },
    { scope: 'email', subject: email, hash: hashThrottleSubject('email', email) },
  ];
}

const defaultThrottleStore = {
  // Incrementing inside the same atomic upsert as the block decision prevents
  // parallel requests from all passing the check before any counter is written.
  async check(keys, now) {
    let retryAfter = 0;

    for (const key of keys) {
      const limit = key.limit ?? THROTTLE_LIMITS[key.scope];
      if (!Number.isFinite(limit)) continue;
      const windowMs = key.windowMs ?? THROTTLE_WINDOW_MS;
      const blockedUntil = new Date(now.getTime() + windowMs);
      const windowStart = new Date(now.getTime() - windowMs);
      const rows = await prisma.$queryRaw`
        INSERT INTO "login_throttles"
          ("scope", "subjectHash", "windowStart", "count", "blockedUntil", "createdAt", "updatedAt")
        VALUES
          (${key.scope}, ${key.hash}, ${now}, 1, NULL, ${now}, ${now})
        ON CONFLICT ("scope", "subjectHash") DO UPDATE SET
          "windowStart" = CASE
            WHEN "login_throttles"."windowStart" <= ${windowStart} THEN ${now}
            ELSE "login_throttles"."windowStart"
          END,
          "count" = CASE
            WHEN "login_throttles"."windowStart" <= ${windowStart} THEN 1
            ELSE "login_throttles"."count" + 1
          END,
          "blockedUntil" = CASE
            WHEN (
              CASE
                WHEN "login_throttles"."windowStart" <= ${windowStart} THEN 1
                ELSE "login_throttles"."count" + 1
              END
            ) > ${limit} THEN ${blockedUntil}::timestamp
            ELSE NULL
          END,
          "updatedAt" = ${now}
        RETURNING "blockedUntil", "count"
      `;
      const row = rows[0];
      const count = Number(row.count ?? 0);
      if (count > limit) {
        const until = row.blockedUntil ? new Date(row.blockedUntil).getTime() : blockedUntil.getTime();
        retryAfter = Math.max(retryAfter, Math.max(1, Math.ceil((until - now.getTime()) / 1000)));
      }
    }

    return retryAfter > 0 ? { allowed: false, retryAfter } : { allowed: true, retryAfter: 0 };
  },

  // The attempt was already counted atomically in check(). This hook is kept
  // so a failed write after credential verification still fails closed.
  async record() {},

  async clear(keys, now = new Date()) {
    for (const key of keys) {
      if (key.scope === 'ip') {
        // Release only the successful request's reservation; earlier failed
        // attempts remain counted for the NAT-aware IP scope.
        await prisma.$executeRaw`
          DELETE FROM "login_throttles"
          WHERE "scope" = ${key.scope} AND "subjectHash" = ${key.hash} AND "count" <= 1
        `;
        await prisma.$executeRaw`
          UPDATE "login_throttles"
          SET
            "count" = "count" - 1,
            "blockedUntil" = CASE
              WHEN "count" - 1 <= ${key.limit ?? THROTTLE_LIMITS.ip} THEN NULL
              ELSE "blockedUntil"
            END,
            "updatedAt" = ${now}
          WHERE "scope" = ${key.scope} AND "subjectHash" = ${key.hash} AND "count" > 1
        `;
      } else {
        await prisma.loginThrottle.deleteMany({
          where: { scope: key.scope, subjectHash: key.hash },
        });
      }
    }
  },

  async reset() {
    await prisma.loginThrottle.deleteMany();
  },
};

let throttleStore = defaultThrottleStore;
let lastPruneAt = 0;

export function setThrottleStoreForTests(store) {
  throttleStore = { ...defaultThrottleStore, ...store };
}

export function resetThrottleStoreForTests() {
  throttleStore = defaultThrottleStore;
  lastPruneAt = 0;
}

export async function pruneLoginThrottles(now = new Date(), batchSize = 500) {
  const cutoff = new Date(now.getTime() - THROTTLE_WINDOW_MS);
  const result = await prisma.$executeRaw`
    DELETE FROM "login_throttles"
    WHERE ctid IN (
      SELECT ctid FROM "login_throttles"
      WHERE "updatedAt" < ${cutoff}
        AND ("blockedUntil" IS NULL OR "blockedUntil" < ${now})
      ORDER BY "updatedAt" ASC
      LIMIT ${batchSize}
    )
  `;
  return result;
}

function maybePrune(now) {
  if (now.getTime() - lastPruneAt < 60 * 1000) return;
  lastPruneAt = now.getTime();
  void pruneLoginThrottles(now).catch(() => {});
}

export async function loginThrottle(req, res, next) {
  const now = new Date();
  const keys = throttleKeys(req);
  req.loginThrottleKeys = keys;
  try {
    const decision = await throttleStore.check(keys, now);
    if (!decision.allowed) {
      res.setHeader('Retry-After', String(decision.retryAfter));
      return res.status(429).json({ error: 'Too many login attempts. Try again later.' });
    }
    maybePrune(now);
    return next();
  } catch {
    return next(throttleUnavailable());
  }
}

export async function recordLoginFailure(req) {
  if (!req.loginThrottleKeys) return;
  try {
    await throttleStore.record(req.loginThrottleKeys, new Date());
  } catch {
    throw throttleUnavailable();
  }
}

export async function clearLoginFailures(req) {
  if (!req.loginThrottleKeys) return;
  // Delete the combined/email counters, but only release the successful
  // request's IP reservation so prior NAT-aware failures remain counted.
  try {
    await throttleStore.clear(req.loginThrottleKeys);
  } catch {
    throw throttleUnavailable();
  }
}

export async function resetLoginThrottle() {
  await throttleStore.reset();
}

function requestIp(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function policyKeys(specs) {
  return specs.map(({ scope, subject, limit, windowMs }) => ({
    scope,
    subject,
    limit,
    windowMs,
    hash: hashThrottleSubject(scope, subject),
  }));
}

async function throttleDecisionHandler(keys, _req, res, next) {
  const now = new Date();
  try {
    const decision = await throttleStore.check(keys, now);
    if (!decision.allowed) {
      res.setHeader('Retry-After', String(decision.retryAfter));
      return res.status(429).json({ error: GENERIC_THROTTLE_MESSAGE });
    }
    maybePrune(now);
    return next();
  } catch {
    return next(new ThrottleUnavailableError('Service temporarily unavailable.'));
  }
}

// Registration is unauthenticated, so it gets both a per-IP and per-email
// limit. Rejected payloads are counted too, before validation runs.
export function createRegisterThrottle({
  ipLimit = REGISTER_THROTTLE_LIMITS.ip,
  emailLimit = REGISTER_THROTTLE_LIMITS.email,
  windowMs = THROTTLE_WINDOW_MS,
} = {}) {
  return function registerThrottle(req, res, next) {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : 'unknown';
    return throttleDecisionHandler(
      policyKeys([
        { scope: 'register_ip', subject: requestIp(req), limit: ipLimit, windowMs },
        { scope: 'register_email', subject: email, limit: emailLimit, windowMs },
      ]),
      req,
      res,
      next
    );
  };
}

// Authenticated high-volume writes get a short window and a per-account cap
// alongside the NAT-aware per-IP cap. Read requests are never counted.
export function createWriteThrottle({
  ipLimit = WRITE_THROTTLE_LIMITS.ip,
  accountLimit = WRITE_THROTTLE_LIMITS.account,
  windowMs = WRITE_THROTTLE_WINDOW_MS,
} = {}) {
  return function writeThrottle(req, res, next) {
    if (!UNSAFE_METHODS.has(req.method)) return next();
    return throttleDecisionHandler(
      policyKeys([
        { scope: 'write_ip', subject: requestIp(req), limit: ipLimit, windowMs },
        {
          scope: 'write_account',
          subject: req.user?.id || 'anonymous',
          limit: accountLimit,
          windowMs,
        },
      ]),
      req,
      res,
      next
    );
  };
}

export const registerThrottle = createRegisterThrottle();
export const writeThrottle = createWriteThrottle();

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

export function privateCacheControl(_req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  return next();
}

function setCsrfCookie(res, token) {
  res.cookie(CSRF_COOKIE, token, {
    httpOnly: false,
    sameSite: 'lax',
    secure: config.isProduction,
    maxAge: 12 * 60 * 60 * 1000,
    path: '/',
  });
}

export function csrfTokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function issueCsrfToken(res, { sessionJti = null } = {}) {
  const token = crypto.randomBytes(32).toString('hex');
  if (sessionJti) {
    const updated = await prisma.authSession.updateMany({
      where: { jti: sessionJti, revokedAt: null },
      data: { csrfHash: csrfTokenHash(token) },
    });
    if (updated.count === 0) throw new Error('CSRF session is not active');
  }
  setCsrfCookie(res, token);
  return token;
}

export function clearCsrfCookie(res) {
  res.clearCookie(CSRF_COOKIE, {
    path: '/',
    sameSite: 'lax',
    secure: config.isProduction,
  });
}

export function csrfProtection({ enabled = config.csrfEnabled } = {}) {
  return async (req, res, next) => {
    if (!enabled || !UNSAFE_METHODS.has(req.method)) return next();

    const cookieToken = req.cookies?.[CSRF_COOKIE];
    const headerToken = req.get?.(CSRF_HEADER) || req.body?._csrf;
    if (!cookieToken || !headerToken || cookieToken !== headerToken) {
      return res.status(403).json({ error: 'CSRF token mismatch' });
    }

    const sessionJti = readSessionJti(req);
    if (sessionJti) {
      try {
        const session = await prisma.authSession.findUnique({
          where: { jti: sessionJti },
          select: { csrfHash: true, revokedAt: true, expiresAt: true },
        });
        if (
          !session
          || session.revokedAt
          || session.expiresAt <= new Date()
          || !session.csrfHash
          || session.csrfHash !== csrfTokenHash(cookieToken)
        ) {
          return res.status(403).json({ error: 'CSRF token mismatch' });
        }
      } catch {
        return res.status(403).json({ error: 'CSRF token mismatch' });
      }
    }
    return next();
  };
}
