import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import cookieParser from 'cookie-parser';
import express from 'express';
import request from 'supertest';
import { app } from '../src/app.js';
import * as security from '../src/middleware/security.js';
import { prisma } from '../src/db.js';
import { createHomeowner, resetDb } from './helpers.js';

const GENERIC_ERROR = 'Too many requests. Try again later.';

beforeEach(async () => {
  await resetDb();
});

function writeApp(options = {}) {
  const instance = express();
  instance.set('trust proxy', true);
  instance.use(express.json());
  instance.use((req, _res, next) => {
    req.user = { id: req.get('x-test-user') || 'account-a' };
    next();
  });
  instance.use(security.createWriteThrottle(options));
  instance.get('/read', (_req, res) => res.json({ ok: true }));
  instance.post('/write', (_req, res) => res.status(201).json({ ok: true }));
  return instance;
}

describe('registration rate limiting', () => {
  test('blocks repeated registration attempts for one email with Retry-After and a generic error', async () => {
    const body = { email: 'register-limit@test.local' };
    for (let index = 0; index < 5; index += 1) {
      const response = await request(app)
        .post('/api/auth/register')
        .set('X-Forwarded-For', `198.51.100.${index + 1}`)
        .send(body);
      assert.equal(response.status, 400);
    }

    const blocked = await request(app)
      .post('/api/auth/register')
      .set('X-Forwarded-For', '198.51.100.200')
      .send(body);
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers['retry-after']) > 0);
    assert.equal(blocked.body.error, GENERIC_ERROR);
    assert.doesNotMatch(JSON.stringify(blocked.body), /register-limit@test\.local/i);
  });

  test('blocks repeated registration attempts from one IP address', async () => {
    const ip = '203.0.113.44';
    for (let index = 0; index < 10; index += 1) {
      const response = await request(app)
        .post('/api/auth/register')
        .set('X-Forwarded-For', ip)
        .send({ email: `register-ip-${index}@test.local` });
      assert.equal(response.status, 400);
    }

    const blocked = await request(app)
      .post('/api/auth/register')
      .set('X-Forwarded-For', ip)
      .send({ email: 'register-ip-final@test.local' });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers['retry-after']) > 0);
    assert.equal(blocked.body.error, GENERIC_ERROR);
  });

  test('stores only hashed registration throttle subjects', async () => {
    await request(app)
      .post('/api/auth/register')
      .set('X-Forwarded-For', '198.51.100.77')
      .send({ email: 'hashed-register@test.local' });

    const rows = await prisma.loginThrottle.findMany({
      where: { scope: { in: ['register_ip', 'register_email'] } },
    });
    assert.ok(rows.length >= 2);
    assert.ok(rows.every((row) => /^[a-f0-9]{64}$/.test(row.subjectHash)));
    assert.equal(JSON.stringify(rows).includes('hashed-register@test.local'), false);
  });
});

describe('write endpoint rate limiting', () => {
  test('limits authenticated writes per account with Retry-After and a generic error', async () => {
    const instance = writeApp({ accountLimit: 2, ipLimit: 100 });
    for (let index = 0; index < 2; index += 1) {
      const response = await request(instance)
        .post('/write')
        .set('X-Forwarded-For', '192.0.2.10')
        .send({});
      assert.equal(response.status, 201);
    }

    const blocked = await request(instance)
      .post('/write')
      .set('X-Forwarded-For', '192.0.2.10')
      .send({});
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers['retry-after']) > 0);
    assert.equal(blocked.body.error, GENERIC_ERROR);
  });

  test('limits authenticated writes per IP across different accounts', async () => {
    const instance = writeApp({ accountLimit: 100, ipLimit: 2 });
    for (const account of ['account-a', 'account-b']) {
      const response = await request(instance)
        .post('/write')
        .set('X-Forwarded-For', '192.0.2.20')
        .set('x-test-user', account)
        .send({});
      assert.equal(response.status, 201);
    }

    const blocked = await request(instance)
      .post('/write')
      .set('X-Forwarded-For', '192.0.2.20')
      .set('x-test-user', 'account-c')
      .send({});
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.error, GENERIC_ERROR);
  });

  test('does not count read requests', async () => {
    const instance = writeApp({ accountLimit: 1, ipLimit: 1 });
    for (let index = 0; index < 3; index += 1) {
      const response = await request(instance)
        .get('/read')
        .set('X-Forwarded-For', '192.0.2.30');
      assert.equal(response.status, 200);
    }
  });

  test('CSRF rejection happens before any write throttle is counted', async () => {
    const instance = express();
    instance.use(express.json());
    instance.use(cookieParser());
    instance.use(security.csrfProtection({ enabled: true }));
    instance.use((req, _res, next) => {
      req.user = { id: 'account-a' };
      next();
    });
    instance.use(security.createWriteThrottle({ accountLimit: 1, ipLimit: 1 }));
    instance.post('/write', (_req, res) => res.status(201).json({ ok: true }));

    for (let index = 0; index < 3; index += 1) {
      const response = await request(instance)
        .post('/write')
        .set('X-Forwarded-For', '192.0.2.40')
        .send({});
      assert.equal(response.status, 403);
      assert.equal(response.body.error, 'CSRF token mismatch');
    }
    assert.equal(await prisma.loginThrottle.count({ where: { scope: 'write_account' } }), 0);
  });

  test('applies the default write policy to homeowner message writes', async () => {
    const homeowner = await createHomeowner({ email: 'write-limit@test.local' });
    for (let index = 0; index < 60; index += 1) {
      const response = await request(app)
        .post('/api/homeowner/messages')
        .set('Cookie', homeowner.cookies)
        .send({});
      assert.equal(response.status, 400);
    }

    const blocked = await request(app)
      .post('/api/homeowner/messages')
      .set('Cookie', homeowner.cookies)
      .send({});
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers['retry-after']) > 0);
    assert.equal(blocked.body.error, GENERIC_ERROR);
  });
});
