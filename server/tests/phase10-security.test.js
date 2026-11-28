import test, { afterEach, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import sharp from 'sharp';
import { app, createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { prisma } from '../src/db.js';
import * as auth from '../src/middleware/auth.js';
import * as security from '../src/middleware/security.js';
import { contractorInput, createAdmin, createHomeowner, resetDb, tinyPng } from './helpers.js';

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(testsDir, '..');
const workspaceRoot = path.resolve(serverRoot, '..');
const IP_SCOPE_LIMIT = 30;
const EMAIL_SCOPE_LIMIT = 10;

function cookieValue(cookies, name) {
  const entry = (cookies || []).find((cookie) => cookie.startsWith(`${name}=`));
  return entry ? decodeURIComponent(entry.split(';')[0].slice(name.length + 1)) : null;
}

function setCookies(agent, cookies) {
  if (cookies) agent.set('Cookie', cookies);
  return agent;
}

async function loginAttempt(body, { ip, appInstance = app } = {}) {
  const agent = request(appInstance).post('/api/auth/login');
  if (ip) agent.set('X-Forwarded-For', ip);
  return agent.send(body);
}

async function createCsrfApp() {
  const csrfApp = express();
  csrfApp.use(express.json());
  csrfApp.use(express.urlencoded({ extended: false }));
  csrfApp.use(cookieParser());
  csrfApp.use(security.csrfProtection({ enabled: true }));
  csrfApp.post('/unsafe', (_req, res) => res.json({ ok: true }));
  return csrfApp;
}

async function csrfFor(cookies) {
  const response = await request(app).get('/api/csrf').set('Cookie', cookies || []);
  assert.equal(response.status, 200);
  return {
    token: response.body.token,
    cookies: response.headers['set-cookie'],
  };
}

// Mirrors the production middleware order: CSRF runs before loginThrottle.
async function createCsrfEnabledLoginApp() {
  const csrfLoginApp = express();
  csrfLoginApp.use(express.json());
  csrfLoginApp.use(cookieParser());
  csrfLoginApp.use(security.csrfProtection({ enabled: true }));
  csrfLoginApp.get('/api/csrf', async (req, res, next) => {
    try {
      const token = await security.issueCsrfToken(res, { sessionJti: auth.readSessionJti(req) });
      return res.json({ token });
    } catch (error) {
      return next(error);
    }
  });
  csrfLoginApp.use('/api/auth/login', security.loginThrottle);
  csrfLoginApp.post('/api/auth/login', async (req, res, next) => {
    try {
      await security.recordLoginFailure(req);
      return res.status(401).json({ error: 'Invalid credentials' });
    } catch (error) {
      return next(error);
    }
  });
  return csrfLoginApp;
}

function configRun(overrides) {
  const script = [
    "import('./src/config.js')",
    "  .then(() => console.log('CONFIG_OK'))",
    "  .catch((error) => { console.error(error.message); process.exit(1); })",
  ].join('\n');
  return spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: serverRoot,
    encoding: 'utf8',
    env: { ...process.env, ...overrides },
  });
}

async function uploadSetup() {
  const admin = await createAdmin();
  const created = await request(app)
    .post('/api/admin/contractors')
    .set('Cookie', admin.cookies)
    .send(contractorInput());
  assert.equal(created.status, 201);
  return { admin, contractorId: created.body.contractor.id };
}

async function postPhoto({ admin, contractorId }, attach) {
  const agent = request(app)
    .post(`/api/admin/contractors/${contractorId}/photos`)
    .set('Cookie', admin.cookies)
    .field('kind', 'portfolio');
  return attach(agent);
}

beforeEach(async () => {
  await resetDb();
});

afterEach(() => {
  security.resetThrottleStoreForTests?.();
});

describe('Phase 10A — shared PostgreSQL login throttle', () => {
  test('login throttle stores HMAC hashes in PostgreSQL and no raw email', async () => {
    await loginAttempt({ email: 'hash-check@test.local', password: 'WrongPassword123!' });
    assert.ok(prisma.loginThrottle, 'shared LoginThrottle table is missing');
    const rows = await prisma.loginThrottle.findMany();
    assert.equal(rows.length, 3);
    assert.ok(rows.every((row) => !JSON.stringify(row).includes('hash-check@test.local')));
    assert.ok(rows.every((row) => /^[a-f0-9]{64}$/.test(row.subjectHash)));
  });

  test('combined scope blocks on the sixth failure', async () => {
    for (let index = 0; index < 5; index += 1) {
      assert.equal(
        (await loginAttempt({ email: 'combined@test.local', password: 'WrongPassword123!' })).status,
        401
      );
    }
    assert.equal(
      (await loginAttempt({ email: 'combined@test.local', password: 'WrongPassword123!' })).status,
      429
    );
  });

  test('429 response includes Retry-After', async () => {
    for (let index = 0; index < 5; index += 1) {
      await loginAttempt({ email: 'retry@test.local', password: 'WrongPassword123!' });
    }
    const blocked = await loginAttempt({ email: 'retry@test.local', password: 'WrongPassword123!' });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers['retry-after']) > 0);
  });

  test('shared store atomically blocks parallel bursts across app instances', async () => {
    const secondApp = createApp();
    const attempts = Array.from({ length: 8 }, (_, index) =>
      loginAttempt(
        { email: 'shared@test.local', password: 'WrongPassword123!' },
        { appInstance: index % 2 === 0 ? app : secondApp }
      )
    );
    const statuses = (await Promise.all(attempts)).map((response) => response.status).sort();
    assert.deepEqual(statuses, [401, 401, 401, 401, 401, 429, 429, 429]);

    const blocked = await loginAttempt(
      { email: 'shared@test.local', password: 'WrongPassword123!' },
      { appInstance: secondApp }
    );
    assert.equal(blocked.status, 429);
  });

  test('window reset starts a fresh count', async () => {
    await loginAttempt({ email: 'window@test.local', password: 'WrongPassword123!' });
    assert.ok(prisma.loginThrottle, 'shared LoginThrottle table is missing');
    await prisma.loginThrottle.updateMany({
      data: { windowStart: new Date(Date.now() - 16 * 60 * 1000), blockedUntil: null, count: 1 },
    });
    for (let index = 0; index < 5; index += 1) {
      assert.equal(
        (await loginAttempt({ email: 'window@test.local', password: 'WrongPassword123!' })).status,
        401
      );
    }
    assert.equal(
      (await loginAttempt({ email: 'window@test.local', password: 'WrongPassword123!' })).status,
      429
    );
  });

  test('stale throttle rows are pruned in a bounded batch', async () => {
    assert.equal(typeof security.pruneLoginThrottles, 'function');
    assert.ok(prisma.loginThrottle, 'shared LoginThrottle table is missing');
    for (let index = 0; index < 3; index += 1) {
      await prisma.loginThrottle.create({
        data: {
          scope: 'ip',
          subjectHash: `stale-${index}-${crypto.randomUUID()}`,
          windowStart: new Date(Date.now() - 60 * 60 * 1000),
          count: 1,
          updatedAt: new Date(Date.now() - 60 * 60 * 1000),
        },
      });
    }
    const removed = await security.pruneLoginThrottles(new Date(), 2);
    assert.equal(removed, 2);
    assert.equal(await prisma.loginThrottle.count(), 1);
  });

  test('IP scope blocks password spraying across many emails', async () => {
    for (let index = 0; index < IP_SCOPE_LIMIT; index += 1) {
      const status = (
        await loginAttempt(
          { email: `spray-${index}@test.local`, password: 'WrongPassword123!' },
          { ip: '203.0.113.10' }
        )
      ).status;
      assert.equal(status, 401);
    }
    const blocked = await loginAttempt(
      { email: 'spray-final@test.local', password: 'WrongPassword123!' },
      { ip: '203.0.113.10' }
    );
    assert.equal(blocked.status, 429);
  });

  test('email scope blocks distributed guessing across many IPs', async () => {
    for (let index = 0; index < EMAIL_SCOPE_LIMIT; index += 1) {
      const status = (
        await loginAttempt(
          { email: 'distributed@test.local', password: 'WrongPassword123!' },
          { ip: `198.51.100.${index + 1}` }
        )
      ).status;
      assert.equal(status, 401);
    }
    const blocked = await loginAttempt(
      { email: 'distributed@test.local', password: 'WrongPassword123!' },
      { ip: '198.51.100.200' }
    );
    assert.equal(blocked.status, 429);
  });

  test('NAT policy allows a successful login below the IP threshold', async () => {
    for (let index = 0; index < IP_SCOPE_LIMIT - 1; index += 1) {
      await loginAttempt(
        { email: `nat-fail-${index}@test.local`, password: 'WrongPassword123!' },
        { ip: '192.0.2.10' }
      );
    }
    const homeowner = await createHomeowner({ email: 'nat-success@test.local' });
    const success = await loginAttempt(
      { email: homeowner.user.email, password: 'TestPassword123!' },
      { ip: '192.0.2.10' }
    );
    assert.equal(success.status, 200);
  });

  test('success clears combined and email scopes but not IP scope', async () => {
    for (let index = 0; index < 4; index += 1) {
      await loginAttempt(
        { email: 'clear-scope@test.local', password: 'WrongPassword123!' },
        { ip: '192.0.2.20' }
      );
    }
    const homeowner = await createHomeowner({ email: 'clear-scope@test.local' });
    const success = await loginAttempt(
      { email: homeowner.user.email, password: 'TestPassword123!' },
      { ip: '192.0.2.20' }
    );
    assert.equal(success.status, 200);

    const afterSuccess = await loginAttempt(
      { email: homeowner.user.email, password: 'WrongPassword123!' },
      { ip: '192.0.2.99' }
    );
    assert.equal(afterSuccess.status, 401);
  });

  test('malformed login payloads are counted', async () => {
    const malformed = { email: 'not-an-email', password: 123 };
    for (let index = 0; index < 5; index += 1) {
      const response = await loginAttempt(malformed, { ip: '203.0.113.77' });
      assert.equal(response.status, 400);
    }
    const blocked = await loginAttempt(malformed, { ip: '203.0.113.77' });
    assert.equal(blocked.status, 429);
  });

  test('login throttle counts failures when CSRF protection is enabled', async () => {
    const csrfLoginApp = await createCsrfEnabledLoginApp();
    const ip = '203.0.113.91';
    const csrf = await request(csrfLoginApp).get('/api/csrf').set('X-Forwarded-For', ip);
    assert.equal(csrf.status, 200);
    const cookies = csrf.headers['set-cookie'];
    const body = { email: 'csrf-throttle@test.local', password: 'WrongPassword123!' };

    for (let index = 0; index < 5; index += 1) {
      const response = await request(csrfLoginApp)
        .post('/api/auth/login')
        .set('Cookie', cookies)
        .set('x-csrf-token', csrf.body.token)
        .set('X-Forwarded-For', ip)
        .send(body);
      assert.equal(response.status, 401);
    }

    const blocked = await request(csrfLoginApp)
      .post('/api/auth/login')
      .set('Cookie', cookies)
      .set('x-csrf-token', csrf.body.token)
      .set('X-Forwarded-For', ip)
      .send(body);
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers['retry-after']) > 0);

    const withoutCsrf = await request(csrfLoginApp)
      .post('/api/auth/login')
      .set('Cookie', cookies)
      .set('X-Forwarded-For', '203.0.113.92')
      .send({ email: 'csrf-throttle-no-token@test.local', password: 'WrongPassword123!' });
    assert.equal(withoutCsrf.status, 403);
    assert.ok(await prisma.loginThrottle.count() > 0);
  });

  test('throttle key rotation changes stored subject hashes', async () => {
    assert.equal(typeof security.hashThrottleSubject, 'function');
    const first = security.hashThrottleSubject('email', 'rotate@test.local', 'rotation-secret-a');
    const second = security.hashThrottleSubject('email', 'rotate@test.local', 'rotation-secret-b');
    assert.notEqual(first, second);
    assert.match(first, /^[a-f0-9]{64}$/);
  });
});

describe('Phase 10A — fail-closed login and enumeration resistance', () => {
  test('store check outage fails closed with generic 503', async () => {
    assert.equal(typeof security.setThrottleStoreForTests, 'function');
    security.setThrottleStoreForTests({
      check: async () => {
        throw new Error('connection refused db://user:password@host');
      },
    });
    const response = await loginAttempt({ email: 'outage@test.local', password: 'WrongPassword123!' });
    assert.equal(response.status, 503);
    assert.equal(response.body.error, 'Authentication temporarily unavailable.');
  });

  test('store record outage fails closed and issues no cookie', async () => {
    assert.equal(typeof security.setThrottleStoreForTests, 'function');
    security.setThrottleStoreForTests({
      record: async () => {
        throw new Error('write failed');
      },
    });
    const response = await loginAttempt({ email: 'record-outage@test.local', password: 'WrongPassword123!' });
    assert.equal(response.status, 503);
    assert.equal(response.body.error, 'Authentication temporarily unavailable.');
    assert.equal(response.headers['set-cookie'], undefined);
  });

  test('missing, suspended, inactive-role and wrong-password logins share one body', async () => {
    const suspended = await createHomeowner({ email: 'suspended-login@test.local' });
    await prisma.user.update({
      where: { id: suspended.user.id },
      data: { status: 'suspended' },
    });
    const inactive = await prisma.user.create({
      data: {
        email: 'inactive-login@test.local',
        passwordHash: await (await import('bcryptjs')).default.hash('TestPassword123!', 12),
        role: 'contractor',
        status: 'suspended',
      },
    });

    const bodies = [
      (await loginAttempt({ email: 'missing-login@test.local', password: 'WrongPassword123!' })).body,
      (await loginAttempt({ email: 'suspended-login@test.local', password: 'TestPassword123!' })).body,
      (await loginAttempt({ email: inactive.email, password: 'TestPassword123!' })).body,
      (await loginAttempt({ email: 'wrong-login@test.local', password: 'WrongPassword123!' })).body,
    ];
    assert.deepEqual(bodies, bodies.map(() => ({ error: 'Invalid credentials' })));
  });

  test('missing-account login performs dummy bcrypt work', async () => {
    const missingStart = Date.now();
    await loginAttempt({ email: 'timing-missing@test.local', password: 'WrongPassword123!' }, { ip: '203.0.113.1' });
    const missingMs = Date.now() - missingStart;
    const existing = await createHomeowner({ email: 'timing-existing@test.local' });
    const existingStart = Date.now();
    await loginAttempt({ email: existing.user.email, password: 'WrongPassword123!' }, { ip: '203.0.113.2' });
    const existingMs = Date.now() - existingStart;
    assert.ok(missingMs > 25, `missing-account login returned too quickly: ${missingMs}ms`);
    assert.ok(existingMs > 25, `wrong-password login returned too quickly: ${existingMs}ms`);
    assert.ok(Math.max(missingMs, existingMs) < Math.min(missingMs, existingMs) * 4);
  });

  test('duplicate registration does not disclose email existence', async () => {
    await createHomeowner({ email: 'duplicate@test.local' });
    const response = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'duplicate@test.local',
        password: 'AnotherPassword123!',
        name: 'Duplicate',
        phone: '9000000001',
      });
    assert.equal(response.status, 409);
    assert.equal(response.body.error, 'Unable to complete request');
    assert.doesNotMatch(response.body.error, /duplicate@test\.local/i);
  });

  test('login rejects strict schema violations without revealing account existence', async () => {
    const response = await loginAttempt({
      email: 'strict@test.local',
      password: 'WrongPassword123!',
      unexpected: true,
    });
    assert.equal(response.status, 400);
    assert.equal(response.body.error, 'Invalid request');
    assert.ok(response.body.details);
    assert.doesNotMatch(JSON.stringify(response.body), /strict@test\.local/i);
  });

  test('authentication outage does not leak database error details', async () => {
    assert.equal(typeof security.setThrottleStoreForTests, 'function');
    security.setThrottleStoreForTests({
      check: async () => {
        throw new Error('secret db password leaked');
      },
    });
    const response = await loginAttempt({ email: 'secret-error@test.local', password: 'WrongPassword123!' });
    assert.equal(response.status, 503);
    assert.doesNotMatch(JSON.stringify(response.body), /secret|password|db/i);
  });

  test('failed login does not set an auth cookie', async () => {
    const response = await loginAttempt({ email: 'no-cookie@test.local', password: 'WrongPassword123!' });
    assert.equal(response.status, 401);
    assert.equal(cookieValue(response.headers['set-cookie'], 'cc_token'), null);
  });
});

describe('Phase 10A — session revocation and JWT hardening', () => {
  test('login issues a jti-bound HS256 JWT and a persisted session', async () => {
    const homeowner = await createHomeowner({ email: 'session-login@test.local' });
    const token = cookieValue(homeowner.cookies, 'cc_token');
    const decoded = jwt.decode(token, { complete: true });
    assert.equal(decoded.header.alg, 'HS256');
    assert.ok(decoded.payload.jti);
    assert.equal(decoded.payload.sub, homeowner.user.id);
    assert.ok(prisma.authSession, 'AuthSession table is missing');
    const session = await prisma.authSession.findUnique({ where: { jti: decoded.payload.jti } });
    assert.ok(session);
    assert.equal(session.userId, homeowner.user.id);
    assert.equal(session.revokedAt, null);
    assert.ok(session.csrfHash);
  });

  test('logout revokes the server-side session', async () => {
    const homeowner = await createHomeowner({ email: 'logout@test.local' });
    const logout = await request(app).post('/api/auth/logout').set('Cookie', homeowner.cookies);
    assert.equal(logout.status, 200);
    const me = await request(app).get('/api/auth/me').set('Cookie', homeowner.cookies);
    assert.equal(me.status, 401);
  });

  test("a second session survives another session's logout", async () => {
    const homeowner = await createHomeowner({ email: 'two-sessions@test.local' });
    const secondLogin = await loginAttempt({ email: homeowner.user.email, password: 'TestPassword123!' });
    assert.equal(secondLogin.status, 200);
    const firstCookies = homeowner.cookies;
    const secondCookies = secondLogin.headers['set-cookie'];

    assert.equal((await request(app).post('/api/auth/logout').set('Cookie', firstCookies)).status, 200);
    assert.equal((await request(app).get('/api/auth/me').set('Cookie', firstCookies)).status, 401);
    assert.equal((await request(app).get('/api/auth/me').set('Cookie', secondCookies)).status, 200);
  });

  test('forged role claim without a session is rejected', async () => {
    const homeowner = await createHomeowner({ email: 'forged@test.local' });
    const token = jwt.sign(
      { sub: homeowner.user.id, email: homeowner.user.email, role: 'admin' },
      process.env.JWT_SECRET,
      { algorithm: 'HS256', expiresIn: '1h' }
    );
    const response = await request(app)
      .get('/api/admin/contractors')
      .set('Cookie', [`cc_token=${token}`]);
    assert.equal(response.status, 401);
  });

  test('HS384 token signed with the JWT secret is rejected', async () => {
    const homeowner = await createHomeowner({ email: 'hs384@test.local' });
    const token = jwt.sign(
      { sub: homeowner.user.id, email: homeowner.user.email, role: homeowner.user.role },
      process.env.JWT_SECRET,
      { algorithm: 'HS384', expiresIn: '1h' }
    );
    const response = await request(app).get('/api/auth/me').set('Cookie', [`cc_token=${token}`]);
    assert.equal(response.status, 401);
  });

  test('revoked session row rejects an otherwise valid JWT', async () => {
    const homeowner = await createHomeowner({ email: 'revoked@test.local' });
    const token = cookieValue(homeowner.cookies, 'cc_token');
    const { jti } = jwt.decode(token);
    assert.ok(prisma.authSession, 'AuthSession table is missing');
    await prisma.authSession.update({ where: { jti }, data: { revokedAt: new Date() } });
    const response = await request(app).get('/api/auth/me').set('Cookie', homeowner.cookies);
    assert.equal(response.status, 401);
  });

  test('expired session row rejects an otherwise valid JWT', async () => {
    const homeowner = await createHomeowner({ email: 'expired-session@test.local' });
    const token = cookieValue(homeowner.cookies, 'cc_token');
    const { jti } = jwt.decode(token);
    assert.ok(prisma.authSession, 'AuthSession table is missing');
    await prisma.authSession.update({
      where: { jti },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const response = await request(app).get('/api/auth/me').set('Cookie', homeowner.cookies);
    assert.equal(response.status, 401);
  });

  test('suspended identity receives 403 on an existing valid session', async () => {
    const homeowner = await createHomeowner({ email: 'session-suspended@test.local' });
    assert.equal((await request(app).get('/api/auth/me').set('Cookie', homeowner.cookies)).status, 200);
    await prisma.user.update({
      where: { id: homeowner.user.id },
      data: { status: 'suspended' },
    });
    assert.equal((await request(app).get('/api/auth/me').set('Cookie', homeowner.cookies)).status, 403);
  });

  test('registration issues a persisted session', async () => {
    const response = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'register-session@test.local',
        password: 'RegisterPassword123!',
        name: 'Registered',
        phone: '9000000002',
      });
    assert.equal(response.status, 201);
    const token = cookieValue(response.headers['set-cookie'], 'cc_token');
    const { jti } = jwt.decode(token);
    assert.ok(prisma.authSession, 'AuthSession table is missing');
    const session = await prisma.authSession.findUnique({ where: { jti } });
    assert.ok(session);
  });

  test('auth response never exposes password hash', async () => {
    await createHomeowner({ email: 'no-hash@test.local' });
    const login = await loginAttempt({ email: 'no-hash@test.local', password: 'TestPassword123!' });
    assert.equal(login.status, 200);
    assert.doesNotMatch(JSON.stringify(login.body), /passwordHash/i);
    const me = await request(app).get('/api/auth/me').set('Cookie', login.headers['set-cookie']);
    assert.doesNotMatch(JSON.stringify(me.body), /passwordHash/i);
  });
});

describe('Phase 10A — session-bound CSRF', () => {
  test('csrf endpoint sets a readable SameSite=Lax cookie', async () => {
    const response = await request(app).get('/api/csrf');
    assert.equal(response.status, 200);
    assert.ok(response.body.token);
    const cookie = (response.headers['set-cookie'] || []).find((item) => item.startsWith('cc_csrf='));
    assert.ok(cookie);
    assert.doesNotMatch(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
  });

  test('authenticated CSRF token is bound to the session', async () => {
    const homeowner = await createHomeowner({ email: 'csrf-bound@test.local' });
    const csrf = await csrfFor(homeowner.cookies);
    assert.ok(prisma.authSession, 'AuthSession table is missing');
    const { jti } = jwt.decode(cookieValue(homeowner.cookies, 'cc_token'));
    const session = await prisma.authSession.findUnique({ where: { jti } });
    assert.equal(security.csrfTokenHash(csrf.token), session.csrfHash);
  });

  test('CSRF token from another session is rejected', async () => {
    const first = await createHomeowner({ email: 'csrf-first@test.local' });
    const second = await createHomeowner({ email: 'csrf-second@test.local' });
    const foreign = await csrfFor(second.cookies);
    const csrfApp = await createCsrfApp();
    const response = await request(csrfApp)
      .post('/unsafe')
      .set('Cookie', [
        ...first.cookies.filter((cookie) => cookie.startsWith('cc_token=')),
        ...foreign.cookies.filter((cookie) => cookie.startsWith('cc_csrf=')),
      ])
      .set('x-csrf-token', foreign.token)
      .send({});
    assert.equal(response.status, 403);
  });

  test('missing CSRF header is rejected with CSRF enabled', async () => {
    const csrfApp = await createCsrfApp();
    const csrf = await csrfFor();
    const response = await request(csrfApp)
      .post('/unsafe')
      .set('Cookie', csrf.cookies)
      .send({});
    assert.equal(response.status, 403);
  });

  test('mismatched CSRF cookie and header are rejected', async () => {
    const csrfApp = await createCsrfApp();
    const csrf = await csrfFor();
    const response = await request(csrfApp)
      .post('/unsafe')
      .set('Cookie', csrf.cookies)
      .set('x-csrf-token', 'not-the-cookie-token')
      .send({});
    assert.equal(response.status, 403);
  });

  test('body _csrf fallback is accepted', async () => {
    const csrfApp = await createCsrfApp();
    const csrf = await csrfFor();
    const response = await request(csrfApp)
      .post('/unsafe')
      .set('Cookie', csrf.cookies)
      .send({ _csrf: csrf.token });
    assert.equal(response.status, 200);
  });

  test('authenticated CSRF token can be rotated', async () => {
    const homeowner = await createHomeowner({ email: 'csrf-rotate@test.local' });
    const first = await csrfFor(homeowner.cookies);
    const second = await csrfFor(homeowner.cookies);
    assert.notEqual(first.token, second.token);
    const csrfApp = await createCsrfApp();
    const rejected = await request(csrfApp)
      .post('/unsafe')
      .set('Cookie', [
        ...homeowner.cookies.filter((cookie) => cookie.startsWith('cc_token=')),
        ...first.cookies.filter((cookie) => cookie.startsWith('cc_csrf=')),
      ])
      .set('x-csrf-token', first.token)
      .send({});
    const accepted = await request(csrfApp)
      .post('/unsafe')
      .set('Cookie', [
        ...homeowner.cookies.filter((cookie) => cookie.startsWith('cc_token=')),
        ...second.cookies.filter((cookie) => cookie.startsWith('cc_csrf=')),
      ])
      .set('x-csrf-token', second.token)
      .send({});
    assert.equal(rejected.status, 403);
    assert.equal(accepted.status, 200);
  });

  test('logout clears the CSRF cookie', async () => {
    const homeowner = await createHomeowner({ email: 'csrf-logout@test.local' });
    const logout = await request(app).post('/api/auth/logout').set('Cookie', homeowner.cookies);
    const csrfCookies = logout.headers['set-cookie'] || [];
    assert.ok(csrfCookies.some((cookie) => cookie.startsWith('cc_csrf=') && /Max-Age=0|Expires=/.test(cookie)));
  });
});

describe('Phase 10A — configuration, secrets and proxy trust', () => {
  test('startup fails without JWT_SECRET', () => {
    const result = configRun({ JWT_SECRET: '' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /JWT_SECRET/);
  });

  test('startup fails without RATE_LIMIT_HMAC_SECRET', () => {
    const result = configRun({ RATE_LIMIT_HMAC_SECRET: '' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /RATE_LIMIT_HMAC_SECRET/);
  });

  test('weak JWT secret is rejected', () => {
    const result = configRun({ JWT_SECRET: 'short-secret' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /JWT_SECRET/);
  });

  test('JWT and rate-limit secrets must differ', () => {
    const shared = 'shared-secret-value-that-is-long-and-varied-2026-abcd-efgh';
    const result = configRun({ JWT_SECRET: shared, RATE_LIMIT_HMAC_SECRET: shared });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /RATE_LIMIT_HMAC_SECRET/);
  });

  test('TRUST_PROXY parser accepts valid forms and rejects invalid forms', () => {
    assert.equal(typeof config.parseTrustProxy, 'function');
    assert.equal(config.parseTrustProxy(undefined), false);
    assert.equal(config.parseTrustProxy('false'), false);
    assert.equal(config.parseTrustProxy('2'), 2);
    assert.deepEqual(config.parseTrustProxy('127.0.0.1, 10.0.0.0/8'), ['127.0.0.1', '10.0.0.0/8']);
    assert.throws(() => config.parseTrustProxy('true'), /TRUST_PROXY_TRUE_CONFIRMED/);
    assert.equal(config.parseTrustProxy('true', { allowTrue: true }), true);
    assert.throws(() => config.parseTrustProxy('untrusted-proxy'));
  });

  test('TRUST_PROXY=true is rejected without explicit confirmation', () => {
    const result = configRun({ TRUST_PROXY: 'true', TRUST_PROXY_TRUE_CONFIRMED: '' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /TRUST_PROXY_TRUE_CONFIRMED/);
  });

  test('TRUST_PROXY=true is accepted with explicit confirmation', () => {
    const result = configRun({ TRUST_PROXY: 'true', TRUST_PROXY_TRUE_CONFIRMED: 'true' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /CONFIG_OK/);
  });

  test('untrusted X-Forwarded-For is ignored by Express', async () => {
    const probe = express();
    probe.set('trust proxy', false);
    probe.get('/ip', (req, res) => res.json({ ip: req.ip }));
    const response = await request(probe).get('/ip').set('X-Forwarded-For', '203.0.113.9');
    assert.notEqual(response.body.ip, '203.0.113.9');
  });
});

describe('Phase 10A — cache, headers, uploads and CSP assets', () => {
  test('private API responses are no-store', async () => {
    const homeowner = await createHomeowner({ email: 'cache-private@test.local' });
    const response = await request(app).get('/api/auth/me').set('Cookie', homeowner.cookies);
    assert.equal(response.status, 200);
    assert.match(response.headers['cache-control'], /no-store/);
  });

  test('public API responses are no-store', async () => {
    const response = await request(app).get('/api/health');
    assert.equal(response.status, 200);
    assert.match(response.headers['cache-control'], /no-store/);
  });

  test('CSP does not allow external font or image origins', async () => {
    const response = await request(app).get('/api/health');
    const csp = response.headers['content-security-policy'];
    assert.match(csp, /font-src 'self' data:/);
    assert.doesNotMatch(csp, /fonts\.googleapis|fonts\.gstatic|googleusercontent/);
  });

  test('client HTML has no external font links', async () => {
    const html = await fs.readFile(path.join(workspaceRoot, 'client', 'index.html'), 'utf8');
    assert.doesNotMatch(html, /fonts\.googleapis|fonts\.gstatic/);
  });

  test('public logo reference is self-hosted', async () => {
    const source = await fs.readFile(
      path.join(workspaceRoot, 'client', 'src', 'public', 'PublicApp.jsx'),
      'utf8'
    );
    assert.doesNotMatch(source, /googleusercontent/);
    assert.match(source, /\/logo\.svg/);
  });

  test('non-image upload is rejected', async () => {
    const setup = await uploadSetup();
    const response = await postPhoto(setup, (agent) =>
      agent.attach('photo', Buffer.from('not an image'), 'test.txt')
    );
    assert.equal(response.status, 400);
  });

  test('SVG content with spoofed image MIME is rejected', async () => {
    const setup = await uploadSetup();
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>');
    const response = await postPhoto(setup, (agent) =>
      agent.attach('photo', svg, { filename: 'spoof.png', contentType: 'image/png' })
    );
    assert.equal(response.status, 400);
  });

  test('oversized upload is rejected', async () => {
    const setup = await uploadSetup();
    const large = Buffer.alloc(5 * 1024 * 1024 + 1, 1);
    const response = await postPhoto(setup, (agent) =>
      agent.attach('photo', large, { filename: 'large.png', contentType: 'image/png' })
    );
    assert.equal(response.status, 400);
  });

  test('multiple files in one upload are rejected', async () => {
    const setup = await uploadSetup();
    const response = await request(app)
      .post(`/api/admin/contractors/${setup.contractorId}/photos`)
      .set('Cookie', setup.admin.cookies)
      .field('kind', 'portfolio')
      .attach('photo', tinyPng, 'one.png')
      .attach('photo', tinyPng, 'two.png');
    assert.equal(response.status, 400);
  });

  test('large-dimension image is rejected and normal image is WebP', async () => {
    const setup = await uploadSetup();
    const large = await sharp({
      create: { width: 9000, height: 10, channels: 3, background: '#ffffff' },
    })
      .png()
      .toBuffer();
    const rejected = await postPhoto(setup, (agent) =>
      agent.attach('photo', large, { filename: 'wide.png', contentType: 'image/png' })
    );
    assert.equal(rejected.status, 400);

    const accepted = await postPhoto(setup, (agent) =>
      agent.attach('photo', tinyPng, { filename: 'tiny.png', contentType: 'image/png' })
    );
    assert.equal(accepted.status, 201);
    assert.match(accepted.body.photo?.url || accepted.body.item?.url || accepted.body.url, /\.webp$/);
  });
});
