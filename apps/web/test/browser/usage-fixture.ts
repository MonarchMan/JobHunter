import type { SqliteDatabaseHandle } from '@jobhunter/common/persistence/connection';
import { SqliteModelRequestRepository } from '@jobhunter/common/persistence/model-request-repository';
/** 只给隔离浏览器夹具填入合成账单，原运行级汇总保持不变。 */
export function seedUsageFixture(client: SqliteDatabaseHandle['client'], runId: string): void {
  const now = Date.now();
  const midnight = Math.floor((now + 8 * 3600000) / 86400000) * 86400000 - 8 * 3600000;
  const calls = Array.from({ length: 28 }, (_, i) => ({
    model: 'usage-fixture-model',
    ...(i === 1
      ? {
          failureReason:
            '原文引用不匹配：' +
            [0, 1, 2]
              .map(
                (index) =>
                  `understanding.domains[${String(index)}].evidence[0] (description) 匹配到多个范围，请加长首尾或改选唯一短语`,
              )
              .join('。'),
        }
      : {}),
    application: 'JobHunter',
    provider: 'api.example.test',
    statusCode: 200,
    durationMs: 5000,
    firstTokenMs: 1000,
    outputTokensPerSecond: 50,
    requestedAt: midnight + Math.floor(((now - midnight) * i) / 28),
    inputTokens: 1000,
    outputTokens: 200,
    cacheReadTokens: 800,
    cacheWriteTokens: 0,
    uncachedInputTokens: 200,
    inputCostMicros: 1000,
    outputCostMicros: 1000,
    cacheReadCostMicros: 1000,
    cacheWriteCostMicros: 0,
    totalCostMicros: 3000,
    currency: 'USD' as const,
    pricingVersion: 'fixture',
    precision: 'reported' as const,
    period: 'fixed' as const,
    rates: { input: 5000000, output: 5000000, cacheRead: 1250000, cacheWrite: null },
  }));
  const ledger = new SqliteModelRequestRepository(client);
  calls.forEach((billing, index) => {
    ledger.save(runId, { id: `fixture:${String(index)}`, state: 'completed', billing });
  });
  const base = calls[0];
  if (!base) throw new Error('Missing usage fixture');
  ledger.save(runId, {
    id: 'fixture:network-failed',
    state: 'completed',
    billing: {
      ...base,
      model: 'network-failed-fixture',
      provider: 'network.example.test',
      requestedAt: now,
      transportError: 'network',
      totalCostMicros: 5000000,
    },
  });
  // 同一供应商分别缺少报价、缺少用量。前者放在昨日，避免改变今日账单的统计口径。
  const unpriced = {
    ...base,
    provider: 'api.deepseek.com',
    inputCostMicros: null,
    outputCostMicros: null,
    cacheReadCostMicros: null,
    cacheWriteCostMicros: null,
    totalCostMicros: null,
    pricingVersion: 'unpriced',
    period: 'unknown',
    precision: 'unpriced',
    rates: null,
  } as const;
  ledger.save(runId, {
    id: 'fixture:unpriced',
    state: 'completed',
    billing: { ...unpriced, model: 'unpriced-fixture', requestedAt: midnight - 1 },
  });
  ledger.save(runId, {
    id: 'fixture:unknown-cost',
    state: 'completed',
    billing: {
      ...unpriced,
      model: 'unknown-cost-fixture',
      requestedAt: now,
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: null,
      cacheWriteTokens: null,
      uncachedInputTokens: null,
    },
  });
  ledger.save(runId, {
    id: 'fixture:deepseek-cny',
    state: 'completed',
    billing: {
      ...base,
      model: 'deepseek-fixture-model',
      currency: 'CNY',
      requestedAt: now,
      inputTokens: 999,
      uncachedInputTokens: 321,
      cacheReadTokens: 678,
      outputTokens: 123,
      totalCostMicros: 12000,
    },
  });
}
