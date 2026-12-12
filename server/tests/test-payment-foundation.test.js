import test, { afterEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import {
  MANUAL_PROVIDER_ID,
  TEST_PROVIDER_ID,
  getPaymentProvider,
  registerPaymentProvider,
  resetPaymentProvidersForTests,
  setActivePaymentProvider,
} from '../src/services/paymentProvider.js';
import { createTestPaymentProvider } from './support/testPayments/provider.js';
import { TestPaymentStore } from './support/testPayments/store.js';
import { cleanupTestPaymentProvider } from './support/testPayments/fixtures.js';

const root = path.resolve(import.meta.dirname, '..');

function runNode(script, env = {}) {
  return spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: root,
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
}

afterEach(async () => {
  resetPaymentProvidersForTests();
});

describe('Stage 1 - test payment foundation', () => {
  test('manual provider remains the default and unknown providers fail closed', () => {
    const provider = getPaymentProvider();
    assert.equal(provider.id, MANUAL_PROVIDER_ID);
    assert.equal(getPaymentProvider('manual').id, MANUAL_PROVIDER_ID);
    assert.throws(() => getPaymentProvider('razorpay'), (error) => {
      assert.equal(error.status, 400);
      assert.match(error.message, /not available/i);
      return true;
    });
    assert.throws(() => getPaymentProvider(TEST_PROVIDER_ID), (error) => {
      assert.equal(error.status, 400);
      assert.match(error.message, /not available/i);
      return true;
    });
  });

  test('test provider cannot be selected when test mode is not explicitly enabled', () => {
    const store = new TestPaymentStore(path.join(os.tmpdir(), `cc-testpay-${process.pid}-select.json`));
    const provider = createTestPaymentProvider({ store });
    registerPaymentProvider(provider, { testOnly: true });
    assert.throws(() => setActivePaymentProvider(TEST_PROVIDER_ID), (error) => {
      assert.equal(error.status, 400);
      assert.match(error.message, /not available/i);
      return true;
    });
    // Manual still resolves.
    assert.equal(getPaymentProvider().id, MANUAL_PROVIDER_ID);
  });

  test('production app rejects test payment hooks', () => {
    const original = config.isProduction;
    config.isProduction = true;
    try {
      assert.throws(
        () => createApp({ testPaymentWebhook() {}, testPaymentControl() {} }),
        /not available in production/i
      );
    } finally {
      config.isProduction = original;
    }
  });

  test('test provider registration is rejected in production', () => {
    const original = config.isProduction;
    config.isProduction = true;
    try {
      assert.throws(
        () => registerPaymentProvider({ id: TEST_PROVIDER_ID, async recordFunding() {} }, { testOnly: true }),
        (error) => {
          assert.equal(error.status, 403);
          return true;
        }
      );
    } finally {
      config.isProduction = original;
      resetPaymentProvidersForTests();
    }
  });

  test('production app has no test payment routes', async () => {
    const original = config.isProduction;
    config.isProduction = true;
    try {
      const productionApp = createApp();
      const configResponse = await request(productionApp).get('/api/test-payments/config');
      assert.equal(configResponse.status, 404);
      const orderResponse = await request(productionApp).post('/api/test-payments/orders').send({});
      assert.equal(orderResponse.status, 404);
    } finally {
      config.isProduction = original;
    }
  });

  test('test payment store is atomic, restart-safe, and cleaned up', async () => {
    const storePath = path.join(os.tmpdir(), `cc-testpay-${process.pid}-store.json`);
    const store = new TestPaymentStore(storePath);
    await store.reset();
    try {
      await store.mutate((state) => {
        state.orders.order_1 = { id: 'order_1', status: 'created', amountPaise: 12345 };
      });
      const restarted = new TestPaymentStore(storePath);
      const loaded = await restarted.load();
      assert.equal(loaded.orders.order_1.status, 'created');
      assert.equal(loaded.orders.order_1.amountPaise, 12345);

      await store.mutate((state) => {
        state.orders.order_1.status = 'captured';
      });
      const loaded2 = await restarted.load();
      assert.equal(loaded2.orders.order_1.status, 'captured');
    } finally {
      await cleanupTestPaymentProvider({ store });
      await assert.rejects(fs.access(storePath));
    }
  });

  test('config fails closed for production test-mode/provider selection', () => {
    const baseEnv = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/cc',
      JWT_SECRET: 'cc-test-jwt-2026-f4d9a1c7e3b8d2605fa6c0b9e1d7a4f2c8e6b3a9',
      RATE_LIMIT_HMAC_SECRET: 'cc-test-ratelimit-2026-b7e2f9a4d1c80635e9f4a2b7d0c6e831a5f9b4d2',
      CLIENT_ORIGIN: 'http://localhost:5173',
      TRUST_PROXY: '1',
    };
    const script = `import './src/config.js'; console.log('loaded');`;

    const enabled = runNode(script, { ...baseEnv, TEST_PAYMENTS_ENABLED: 'true', PAYMENT_PROVIDER: 'manual' });
    assert.notEqual(enabled.status, 0);
    assert.match(enabled.stderr + enabled.stdout, /not allowed in production/i);

    const provider = runNode(script, { ...baseEnv, TEST_PAYMENTS_ENABLED: 'false', PAYMENT_PROVIDER: 'test' });
    assert.notEqual(provider.status, 0);
    assert.match(provider.stderr + provider.stdout, /not allowed in production/i);
  });
});
