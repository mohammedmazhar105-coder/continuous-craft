import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import {
  CSRF_COOKIE,
  csrfProtection,
  resetLoginThrottle,
} from '../src/middleware/security.js';
import { bootstrapAdmin } from '../src/services/bootstrapAdmin.js';
import { createHomeowner, resetDb } from './helpers.js';

function fakeRequest(method, cookie, header) {
  return {
    method,
    cookies: cookie ? { [CSRF_COOKIE]: cookie } : {},
    get: (name) => (name.toLowerCase() === 'x-csrf-token' ? header : undefined),
  };
}

function fakeResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

beforeEach(async () => {
  await resetDb();
});

describe('security controls', () => {
  test('public responses include baseline security headers', async () => {
    const response = await request(app).get('/api/health');
    assert.equal(response.status, 200);
    assert.equal(response.headers['x-content-type-options'], 'nosniff');
    assert.equal(response.headers['x-frame-options'], 'DENY');
    assert.equal(response.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    assert.match(response.headers['permissions-policy'], /camera=\(\)/);
    assert.match(response.headers['content-security-policy'], /default-src 'self'/);
  });

  test('CSRF middleware protects unsafe methods and accepts matching double-submit tokens', async () => {
    const middleware = csrfProtection({ enabled: true });

    let called = false;
    await middleware(fakeRequest('GET'), fakeResponse(), () => { called = true; });
    assert.equal(called, true);

    const missing = fakeResponse();
    await middleware(fakeRequest('POST'), missing, () => { called = true; });
    assert.equal(missing.statusCode, 403);
    assert.equal(missing.body.error, 'CSRF token mismatch');

    const mismatch = fakeResponse();
    await middleware(fakeRequest('POST', 'cookie-token', 'header-token'), mismatch, () => {});
    assert.equal(mismatch.statusCode, 403);

    let accepted = false;
    await middleware(fakeRequest('DELETE', 'same-token', 'same-token'), fakeResponse(), () => { accepted = true; });
    assert.equal(accepted, true);
  });

  test('repeated failed logins are throttled without blocking successful credentials', async () => {
    for (let index = 0; index < 5; index += 1) {
      const response = await request(app)
        .post('/api/auth/login')
        .send({ email: 'throttle@test.local', password: 'WrongPassword123!' });
      assert.equal(response.status, 401);
    }

    const blocked = await request(app)
      .post('/api/auth/login')
      .send({ email: 'throttle@test.local', password: 'WrongPassword123!' });
    assert.equal(blocked.status, 429);

    const homeowner = await createHomeowner({ email: 'throttle-ok@test.local' });
    for (let index = 0; index < 4; index += 1) {
      await request(app)
        .post('/api/auth/login')
        .send({ email: 'throttle-ok@test.local', password: 'WrongPassword123!' });
    }
    const success = await request(app)
      .post('/api/auth/login')
      .send({ email: 'throttle-ok@test.local', password: 'TestPassword123!' });
    assert.equal(success.status, 200);
    assert.ok(homeowner.user.id);
  });

  test('admin bootstrap never elevates or rewrites an existing account', async () => {
    const email = 'bootstrap-existing@test.local';
    const homeowner = await createHomeowner({ email, name: 'Original Name' });

    await bootstrapAdmin({
      email,
      password: 'DifferentPassword123!',
      name: 'Overwritten Name',
    });

    const after = await prisma.user.findUnique({ where: { email } });
    assert.equal(after.id, homeowner.user.id);
    assert.equal(after.role, 'homeowner');
    assert.equal(after.status, 'active');
    assert.equal(after.name, 'Original Name');
    assert.equal(after.passwordHash, homeowner.user.passwordHash);
    assert.equal(await bcrypt.compare('TestPassword123!', after.passwordHash), true);
  });
});
