import { afterEach, describe, expect, it } from 'vitest';
import type { AgentRunRecord } from '../src/agent/index.js';
import { ModelPriceSettings } from '../src/config/pricing-settings.js';
import { modelBillingSchema, type ModelBilling } from '../src/contracts/model-usage.js';
import { SqliteAgentRunStore } from '../src/persistence/agent-run-store.js';
import { openSqliteDatabase, type SqliteDatabaseHandle } from '../src/persistence/connection.js';
import { SqliteModelRequestRepository } from '../src/persistence/model-request-repository.js';
import { createTemporaryDataRoot } from '../src/testing/index.js';
import { backfillModelRequestPricing } from '../src/usage/repricing.js';

const resources: {
  root: Awaited<ReturnType<typeof createTemporaryDataRoot>>;
  db: SqliteDatabaseHandle;
}[] = [];

afterEach(async () => {
  for (const resource of resources.splice(0)) {
    resource.db.close();
    await resource.root.cleanup();
  }
});

/** 使用完整迁移和合成账单验证真实 SQLite 条件更新，不接触用户账本。 */
async function setup(): Promise<{
  store: SqliteAgentRunStore;
  ledger: SqliteModelRequestRepository;
  prices: ModelPriceSettings;
}> {
  const root = await createTemporaryDataRoot('model-repricing-');
  const db = openSqliteDatabase({ dataRoot: root.path });
  resources.push({ root, db });
  return {
    store: new SqliteAgentRunStore(db.client),
    ledger: new SqliteModelRequestRepository(db.client),
    prices: new ModelPriceSettings(root.path),
  };
}

function running(id: string): AgentRunRecord {
  return {
    id,
    agentKey: 'repricing-fixture',
    definitionHash: 'a'.repeat(64),
    modelConfigHash: 'b'.repeat(64),
    inputHash: 'c'.repeat(64),
    cacheKey: id,
    status: 'running',
    output: null,
    outputHash: null,
    errorCategory: null,
    errorSummary: null,
    inputTokens: null,
    outputTokens: null,
    estimatedCostMicros: null,
    costCurrency: 'USD',
    pricingVersion: 'unpriced',
    startedAt: 1,
    finishedAt: null,
  };
}

function billing(id: string, overrides: Partial<ModelBilling> = {}): ModelBilling {
  return modelBillingSchema.parse({
    requestId: id,
    application: 'JobHunter',
    provider: 'gateway.test',
    model: 'unknown-model',
    requestedAt: Date.parse('2026-12-17T08:10:08.168Z'),
    inputTokens: 1000,
    outputTokens: 100,
    cacheReadTokens: 200,
    cacheWriteTokens: 0,
    uncachedInputTokens: 800,
    inputCostMicros: null,
    outputCostMicros: null,
    cacheReadCostMicros: null,
    cacheWriteCostMicros: null,
    totalCostMicros: null,
    currency: 'USD',
    pricingVersion: 'unpriced',
    period: 'unknown',
    precision: 'unpriced',
    rates: null,
    ...overrides,
  });
}

describe('model request pricing backfill', () => {
  it('backfills catalog prices once and refreshes run totals without changing snapshots', async () => {
    const { store, ledger, prices } = await setup();
    store.createRunning(running('catalog-run'));
    ledger.save('catalog-run', {
      id: 'catalog-target',
      state: 'completed',
      billing: billing('catalog-target', { model: 'DeepSeek-V4.1-Flash-1214' }),
    });
    ledger.save('catalog-run', {
      id: 'known-snapshot',
      state: 'completed',
      billing: billing('known-snapshot', {
        inputTokens: 10,
        outputTokens: 0,
        cacheReadTokens: 0,
        uncachedInputTokens: 10,
        inputCostMicros: 50,
        outputCostMicros: 0,
        cacheReadCostMicros: 0,
        cacheWriteCostMicros: 0,
        totalCostMicros: 50,
        pricingVersion: 'stored-snapshot',
        period: 'fixed',
        precision: 'reported',
      }),
    });
    ledger.save('catalog-run', {
      id: 'known-free',
      state: 'completed',
      billing: billing('known-free', {
        inputCostMicros: 0,
        outputCostMicros: 0,
        cacheReadCostMicros: 0,
        cacheWriteCostMicros: 0,
        totalCostMicros: 0,
        pricingVersion: 'free-zero',
        period: 'fixed',
        precision: 'reported',
      }),
    });
    ledger.save('catalog-run', {
      id: 'no-usage',
      state: 'completed',
      billing: billing('no-usage', {
        inputTokens: null,
        outputTokens: null,
        cacheReadTokens: null,
        cacheWriteTokens: null,
        uncachedInputTokens: null,
      }),
    });

    expect(backfillModelRequestPricing(ledger, prices)).toBe(1);
    expect(backfillModelRequestPricing(ledger, prices)).toBe(0);
    const calls = new Map(ledger.listForRun('catalog-run').map((call) => [call.requestId, call]));
    expect(calls.get('catalog-target')).toMatchObject({
      inputCostMicros: 240,
      outputCostMicros: 120,
      cacheReadCostMicros: 1,
      totalCostMicros: 361,
      precision: 'reported',
    });
    expect(calls.get('catalog-target')?.pricingVersion).toContain('gateway-reference-cc-switch');
    expect(calls.get('known-snapshot')).toMatchObject({
      totalCostMicros: 50,
      pricingVersion: 'stored-snapshot',
    });
    expect(calls.get('known-free')).toMatchObject({
      totalCostMicros: 0,
      pricingVersion: 'free-zero',
    });
    expect(calls.get('no-usage')).toMatchObject({
      totalCostMicros: null,
      precision: 'unpriced',
    });
    expect(store.get('catalog-run')).toMatchObject({
      estimatedCostMicros: 411,
    });
    expect(store.get('catalog-run')?.pricingVersion).not.toBe('unpriced');
  });

  it('uses a saved override for only the matching case-insensitive scope', async () => {
    const { store, ledger, prices } = await setup();
    store.createRunning(running('custom-run'));
    store.createRunning(running('other-run'));
    ledger.save('custom-run', {
      id: 'custom-target',
      state: 'completed',
      billing: billing('custom-target', {
        model: 'Custom-Model',
        inputTokens: 100,
        outputTokens: 10,
        cacheReadTokens: 0,
        uncachedInputTokens: 100,
      }),
    });
    ledger.save('other-run', {
      id: 'other-target',
      state: 'completed',
      billing: billing('other-target', { provider: 'other.test', model: 'other-model' }),
    });
    prices.save({
      provider: 'gateway.test',
      model: 'custom-model',
      currency: 'USD',
      rates: { inputPrice: 2, outputPrice: 4, cacheReadPrice: 0, cacheWritePrice: 0 },
    });

    expect(
      backfillModelRequestPricing(ledger, prices, {
        provider: 'gateway.test',
        model: 'CUSTOM-MODEL',
        currency: 'USD',
      }),
    ).toBe(1);
    expect(ledger.listForRun('custom-run')[0]).toMatchObject({
      inputCostMicros: 200,
      outputCostMicros: 40,
      totalCostMicros: 240,
      precision: 'reported',
    });
    expect(store.get('custom-run')?.estimatedCostMicros).toBe(240);
    expect(ledger.listForRun('other-run')[0]).toMatchObject({
      totalCostMicros: null,
      precision: 'unpriced',
    });
    expect(store.get('other-run')?.estimatedCostMicros).toBeNull();
    expect(backfillModelRequestPricing(ledger, prices)).toBe(0);
  });
});
