import { parseId } from '@jobhunter/common/domain';
import { expect, it, vi } from 'vitest';
import { OnlineSourceHealthService } from '../src/sync/online-source-health-service.js';
import type { SyncSourceRecord } from '../src/sync/model.js';
import { fixtureIndustry } from './fixtures/industry-packages.js';
import { composeSourceRuntime } from '../src/sources/catalog/runtime.js';

const source: SyncSourceRecord = {
  id: parseId('018f0000-0000-7000-8000-00000000f001', 'JobSource'),
  companyId: parseId('018f0000-0000-7000-8000-00000000f002', 'Company'),
  adapterKey: 'fixture.intern',
  config: {},
  syncPolicyVersion: 'v1',
  syncPolicy: {
    staleAfterMisses: 2,
    closeAfterMisses: 3,
    degradedAfterFailures: 2,
    unhealthyAfterFailures: 4,
    enrichNewRevisions: false,
    requestTimeoutMs: 5_000,
  },
  enabled: true,
  cursor: null,
  consecutiveFailures: 0,
  healthStatus: 'unknown',
  lastSuccessAt: null,
};

it('仅对已注册来源探活，未注册的入口直接报告配置错误', async () => {
  const { registry } = composeSourceRuntime([fixtureIndustry('fixture', 1)]);
  const { adapter } = registry.resolve(source.adapterKey, source.config);
  const discover = vi.spyOn(adapter, 'discover');
  const normalize = vi.spyOn(adapter, 'normalize');
  const healthCheck = vi.spyOn(adapter, 'healthCheck');
  const createContext = vi.fn(
    (_record: SyncSourceRecord, config: unknown, signal: AbortSignal) => ({
      sourceId: source.id,
      companyId: source.companyId,
      requestId: 'doctor-online',
      config,
      signal,
      timeoutMs: 5_000,
      http: { request: () => Promise.reject(new Error('意外请求')) },
    }),
  );
  const service = new OnlineSourceHealthService({ registry, createContext, now: () => 100 });
  const unregistered = { ...source, adapterKey: 'blocked.source' };
  const result = await service.check([unregistered, source], new AbortController().signal);
  expect(result).toMatchObject([
    {
      sourceId: source.id,
      adapterKey: unregistered.adapterKey,
      health: {
        status: 'unhealthy',
        errorCategory: 'invalid_config',
        signals: [{ key: 'health-check', ok: false }],
      },
    },
    { sourceId: source.id, adapterKey: source.adapterKey, health: { status: 'healthy' } },
  ]);
  expect(createContext).toHaveBeenCalledOnce();
  expect(createContext.mock.calls[0]?.[0]).toEqual(source);
  expect(healthCheck).toHaveBeenCalledOnce();
  expect(discover).not.toHaveBeenCalled();
  expect(normalize).not.toHaveBeenCalled();
});
