import { setTimeout as delay } from 'node:timers/promises';
import { parseId } from '@jobhunter/common/domain';
import {
  FetchSourceHttpClient,
  TokenBucketSourceRateLimitGate,
  collectDiscovery,
  type DiscoveredJob,
  type DiscoverContext,
  type DiscoveryEvent,
  type JobSourceAdapter,
  type NormalizedSourceJob,
  type SourceRateLimitGate,
} from '@jobhunter/recruitment/source-contracts';
import { expect } from 'vitest';
import { firstPartyPhysicalSourceCatalog } from '../../src/sources/index.js';

/** 同一轮受控采集的请求间隔至少五秒，取消信号可以中断等待。 */
class OnlineSmokeGate implements SourceRateLimitGate {
  #nextAt = 0;

  public async beforeRequest(input: {
    readonly sourceKey: string;
    readonly signal: AbortSignal;
  }): Promise<void> {
    const waitMs = Math.max(0, this.#nextAt - Date.now());
    if (waitMs > 0) await delay(waitMs, undefined, { signal: input.signal });
    this.#nextAt = Date.now() + 5_000;
  }
}

/** 只在用例启动后构造 HTTP 客户端，直接使用目录中该适配器对应的公司与来源。 */
export function onlineContext<TConfig>(
  key: string,
  config: TConfig,
  budgetMs: number,
  timeoutMs = 20_000,
  paced: boolean | SourceRateLimitGate = false,
): DiscoverContext<TConfig> {
  const entry = firstPartyPhysicalSourceCatalog.find(({ source }) => source.adapterKey === key);
  if (!entry) throw new Error(`Missing source ${key}`);
  return {
    companyId: parseId(entry.company.id, 'Company'),
    sourceId: parseId(entry.source.id, 'JobSource'),
    requestId: `${key}-online-${String(Date.now())}`,
    config,
    signal: AbortSignal.timeout(budgetMs),
    timeoutMs,
    cursor: null,
    http: new FetchSourceHttpClient(
      paced ? { rateLimitGate: paced === true ? new OnlineSmokeGate() : paced } : {},
    ),
  };
}

/** 保留首条正文与全部 ID，避免为去重检查缓存整批职位的原始响应。 */
export async function firstOnlineJob<TConfig, TDetail>(
  adapter: JobSourceAdapter<TConfig, TDetail>,
  pageSize: number,
  { budgetMs = 120_000, timeoutMs = 20_000, paced = false } = {},
): Promise<NormalizedSourceJob['job']> {
  const ctx = onlineContext(
    adapter.metadata.key,
    adapter.configSchema.parse({ pageSize }),
    budgetMs,
    timeoutMs,
    paced,
  );
  let first: Extract<DiscoveryEvent, { type: 'job' }> | undefined;
  let completion: Extract<DiscoveryEvent, { type: 'complete' }> | undefined;
  const ids: string[] = [];
  for await (const event of adapter.discover(ctx)) {
    if (event.type === 'job') {
      first ??= event;
      ids.push(event.job.externalJobId);
    }
    if (event.type === 'complete') completion = event;
  }
  expect(completion?.coverage, JSON.stringify(completion?.diagnostics)).toBe('complete');
  if (completion?.diagnostics?.duplicateIds)
    expect(completion.diagnostics.absenceReliable).toBe(false);
  expect(new Set(ids).size).toBe(ids.length);
  if (!first) throw new Error(`No public job in ${adapter.metadata.key}`);
  const detail = await adapter.fetchDetail?.(first.job, ctx);
  const { job } = await adapter.normalize({ discovered: first.job, detail: detail ?? null }, ctx);
  expect(job.externalJobId).toBe(first.job.externalJobId);
  return job;
}

/** 真实首尾页只取一条详情，页长必须使用正式适配器配置，线上总数恰满两页时不能推断没有后续。 */
export async function checkOnlineSample<C extends { pageSize: number }, D>(
  adapter: JobSourceAdapter<C, D>,
  verify: (ctx: DiscoverContext<C>, first: DiscoveredJob, jobs: DiscoveredJob[]) => Promise<void>,
): Promise<void> {
  const key = adapter.metadata.key;
  const config = adapter.configSchema.parse({ maximumPages: 2, pageSampling: 'first-last' });
  const gate = new TokenBucketSourceRateLimitGate(
    new Map([[key, { requestsPerMinute: 12, burst: 1 }]]),
  );
  const ctx = onlineContext(key, config, 60_000, 20_000, gate);
  const jobs: DiscoveredJob[] = [];
  const pages: number[] = [];
  const { completion } = await collectDiscovery(
    (async function* () {
      for await (const event of adapter.discover(ctx)) {
        if (event.type === 'job') jobs.push(event.job);
        if (event.type === 'page') pages.push(event.page);
        yield event;
      }
    })(),
  );
  const total = completion.diagnostics?.expectedCount;
  const first = jobs[0];
  if (!first || !total) throw new Error('Expected public jobs.');
  const size = config.pageSize;
  const last = Math.ceil(total / size);
  const reason = last > 2 ? 'sampled_pages' : total === 2 * size ? 'maximum_pages_reached' : null;
  expect(pages).toEqual(total < size ? [1] : [1, Math.max(2, last)]);
  expect(completion).toMatchObject({
    coverage: reason ? 'partial' : 'complete',
    diagnostics: { reason, duplicateIds: 0, totalChanged: false },
  });
  expect(jobs).toHaveLength(last === 1 ? total : size + total - (last - 1) * size);
  await verify(ctx, first, jobs);
  console.info(
    JSON.stringify({
      at: new Date().toISOString(),
      key,
      total,
      pages,
      sampledJobs: jobs.length,
      detailId: first.externalJobId,
      detailVerified: true,
      coverage: completion.coverage,
      reason,
    }),
  );
}
