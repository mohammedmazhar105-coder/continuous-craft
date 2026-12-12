import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../../src/app.js';
import { config } from '../../../src/config.js';
import { getPaymentProvider, registerPaymentProvider, resetPaymentProvidersForTests, setActivePaymentProvider, TEST_PROVIDER_ID } from '../../../src/services/paymentProvider.js';
import { createTestPaymentProvider } from './provider.js';
import { mountTestPaymentControl } from './router.js';
import { mountTestPaymentWebhook } from './webhook.js';
import { TestPaymentStore } from './store.js';

export function defaultTestPaymentStorePath(label = 'default') {
  const safe = String(label).replace(/[^a-zA-Z0-9._-]+/g, '-');
  return path.resolve(config.testPaymentStorePath || path.join(os.tmpdir(), `cc-test-payment-store-${safe}.json`));
}

// Test-only configuration switch. This never runs in production and is the
// explicit equivalent of setting TEST_PAYMENTS_ENABLED for an isolated test.
export function enableTestPaymentsForTests({ label = 'default' } = {}) {
  if (config.isProduction) throw new Error('Test payments are not available in production');
  config.testPaymentsEnabled = true;
  config.testPaymentStorePath = defaultTestPaymentStorePath(label);
  config.testPaymentCheckoutSecret = config.testPaymentCheckoutSecret
    || randomBytes(32).toString('hex');
  config.testPaymentWebhookSecret = config.testPaymentWebhookSecret
    || randomBytes(32).toString('hex');
}

export async function setupTestPaymentProvider({
  label = 'default',
  storePath = defaultTestPaymentStorePath(label),
  resetStore = true,
} = {}) {
  enableTestPaymentsForTests({ label });
  resetPaymentProvidersForTests();
  const store = new TestPaymentStore(storePath);
  if (resetStore) await store.reset();
  else await store.load();
  const provider = createTestPaymentProvider({ store });
  registerPaymentProvider(provider, { testOnly: true });
  setActivePaymentProvider(TEST_PROVIDER_ID);
  return { provider, store, storePath };
}

export function createTestPaymentApp({ provider, store, adminId } = {}) {
  const options = {
    testPaymentControl: (app) => mountTestPaymentControl(app, { provider, store }),
  };
  if (adminId) {
    options.testPaymentWebhook = (app) => mountTestPaymentWebhook(app, { provider, adminId });
  }
  return createApp(options);
}

export async function cleanupTestPaymentProvider({ store } = {}) {
  try {
    if (store) await store.remove();
  } finally {
    resetPaymentProvidersForTests();
    config.testPaymentsEnabled = false;
    config.testPaymentStorePath = '';
  }
}

export function assertManualProviderActive() {
  const provider = getPaymentProvider('manual');
  if (provider.id !== 'manual') throw new Error('Manual provider is not active');
  return provider;
}
