import fs from 'node:fs/promises';
import path from 'node:path';

const EMPTY = {
  version: 1,
  orders: {},
  payments: {},
  attempts: {},
  webhookEvents: {},
  outbox: [],
  reconciliations: {},
};

export function emptyTestPaymentStore() {
  return structuredClone(EMPTY);
}

export class TestPaymentStore {
  constructor(filePath) {
    this.filePath = path.resolve(filePath);
    this.state = emptyTestPaymentStore();
    this.writeQueue = Promise.resolve();
  }

  async load() {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      this.state = {
        ...emptyTestPaymentStore(),
        ...parsed,
        orders: parsed.orders || {},
        payments: parsed.payments || {},
        attempts: parsed.attempts || {},
        webhookEvents: parsed.webhookEvents || {},
        outbox: Array.isArray(parsed.outbox) ? parsed.outbox : [],
        reconciliations: parsed.reconciliations || {},
      };
    } catch (error) {
      if (error?.code === 'ENOENT') {
        this.state = emptyTestPaymentStore();
        return this.state;
      }
      throw error;
    }
    return this.state;
  }

  snapshot() {
    return structuredClone(this.state);
  }

  async mutate(fn) {
    const run = async () => {
      await this.load().catch((error) => {
        if (error?.code !== 'ENOENT') throw error;
        this.state = emptyTestPaymentStore();
      });
      const next = structuredClone(this.state);
      const result = await fn(next);
      this.state = next;
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(this.state, null, 2));
      await fs.rename(tmp, this.filePath);
      return result;
    };
    this.writeQueue = this.writeQueue.then(run, run);
    return this.writeQueue;
  }

  async reset() {
    this.state = emptyTestPaymentStore();
    await fs.rm(this.filePath, { force: true });
    return this.state;
  }

  async remove() {
    await fs.rm(this.filePath, { force: true });
  }
}
