import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app.js';
import { cookiesFor, createHomeowner, resetDb } from './helpers.js';

const missingUuid = '00000000-0000-4000-8000-000000000000';

function expectStatus(response, status) {
  assert.equal(response.status, status, `${response.body?.error || ''} ${response.text || ''}`);
  return response.body;
}

beforeEach(async () => {
  await resetDb();
});

describe('functional state regression', () => {
  test('health endpoint is public and healthy', async () => {
    const body = expectStatus(await request(app).get('/api/health'), 200);
    assert.deepEqual(body, { ok: true });
  });

  test('public contractor list returns an empty collection with no sample data', async () => {
    const body = expectStatus(await request(app).get('/api/public/contractors'), 200);
    assert.deepEqual(body.contractors, []);
    assert.equal(body.total, 0);
    assert.equal(body.page, 1);
    assert.equal(body.pageSize, 12);
    assert.equal(body.totalPages, 1);
    assert.deepEqual(body.facets, { areas: [], specialities: [] });
  });

  test('public detail distinguishes malformed ids from missing records', async () => {
    const invalid = expectStatus(await request(app).get('/api/public/contractors/not-a-uuid'), 400);
    assert.equal(invalid.error, 'Invalid id');

    const missing = expectStatus(await request(app).get(`/api/public/contractors/${missingUuid}`), 404);
    assert.equal(missing.error, 'Contractor not found');
  });

  test('login rejects invalid payloads and unrecognised credentials', async () => {
    const invalid = expectStatus(await request(app).post('/api/auth/login').send({ email: 'bad', password: '' }), 400);
    assert.ok(invalid.details);

    const unrecognised = expectStatus(
      await request(app)
        .post('/api/auth/login')
        .send({ email: 'nobody@test.local', password: 'TestPassword123!' }),
      401
    );
    assert.equal(unrecognised.error, 'Invalid credentials');
  });

  test('homeowner dashboard rejects missing and wrong-role sessions', async () => {
    expectStatus(await request(app).get('/api/homeowner/dashboard'), 401);
    expectStatus(
      await request(app)
        .get('/api/homeowner/dashboard')
        .set('Cookie', await cookiesFor('admin', 'stage2-admin@test.local')),
      403
    );
  });

  test('homeowner dashboard empty state contains no invented records', async () => {
    const homeowner = await createHomeowner({ email: 'stage2-homeowner@test.local' });
    const body = expectStatus(
      await request(app).get('/api/homeowner/dashboard').set('Cookie', homeowner.cookies),
      200
    );

    assert.equal(body.account.id, homeowner.user.id);
    assert.equal(body.account.role, 'homeowner');
    assert.deepEqual(body.activeProjects, { count: 0, items: [] });
    assert.deepEqual(body.awaitingAction, { count: 0, items: [] });
    assert.deepEqual(body.quotesAwaitingDecision, { count: 0, items: [] });
    assert.deepEqual(body.upcomingMilestones, { count: 0, items: [] });
    assert.deepEqual(body.recentActivity, []);
    assert.equal(body.unreadNotifications, 0);
    assert.match(body.support.note, /in-app messages/i);
  });
});
