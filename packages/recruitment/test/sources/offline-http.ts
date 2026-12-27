import { firstPartyPhysicalSourceCatalog } from '../../src/sources/catalog/industry-packages.js';
import { parseId } from '@jobhunter/common/domain';
import type { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { readFile } from 'node:fs/promises';
import { expect } from 'vitest';
import {
  collectDiscovery,
  defineSourceContractSuite,
  SourceError,
  type JobSourceAdapter,
  type NormalizedSourceJob,
  type DiscoveredJob,
  type DiscoveryEvent,
  type DiscoverContext,
  type SourcePageCollection,
  type SourcePageClient,
  type SourcePageCollectionRequest,
  type SourcePageCollectionPage,
  type SourceHttpClient,
  type SourceHttpRequest,
  type SourceHttpResponse,
} from '@jobhunter/recruitment/source-contracts';

/** 读取已签入的 JSON 样本，数据校验交给各来源自己的协议。 */
export async function readSample(path: string): Promise<unknown> {
  const text = await readFile(new URL(`./fixtures/${path}`, import.meta.url), 'utf8');
  return JSON.parse(text) as unknown;
}

/** 只替代传输层，保留真实请求路径、参数和来源的响应解析。 */
export function sampleClient(
  reply: (request: SourceHttpRequest) => unknown,
  contentType = 'application/json',
): SourceHttpClient {
  return {
    request<T>(request: SourceHttpRequest): Promise<SourceHttpResponse<T>> {
      return Promise.resolve({
        status: 200,
        url: request.url,
        headers: new Headers({ 'content-type': contentType }),
        body: reply(request) as T,
      });
    },
  };
}

/** 每次调用生成新信号与独立客户端，可按场景注入异常响应。 */
export function createContext<T>(
  key: string,
  config: T,
  client: () => SourceHttpClient = () =>
    sampleClient(() => {
      throw new Error('意外的 HTTP 请求');
    }),
): (http?: SourceHttpClient) => DiscoverContext<T> {
  const row = firstPartyPhysicalSourceCatalog.find(({ source }) => source.adapterKey === key);
  if (!row) throw new Error('未注册的招聘入口 ' + key);
  return (http = client()) => ({
    companyId: parseId(row.company.id, 'Company'),
    sourceId: parseId(row.source.id, 'JobSource'),
    requestId: key + '-fixture',
    config,
    http,
    cursor: null,
    signal: new AbortController().signal,
    timeoutMs: 1_000,
  });
}

/** 列表与健康探测都必须保留上游访问受阻的错误分类。 */
export async function expectAccessBlocked<T, D>(
  adapter: JobSourceAdapter<T, D>,
  context: (http: SourceHttpClient) => DiscoverContext<T>,
): Promise<void> {
  const blocked: SourceHttpClient = {
    request: () => Promise.reject(new SourceError('access_blocked', 'Fixture challenge.')),
  };
  await expect(collectDiscovery(adapter.discover(context(blocked)))).rejects.toMatchObject({
    category: 'access_blocked',
  });
  await expect(adapter.healthCheck(context(blocked))).resolves.toMatchObject({
    status: 'unhealthy',
    errorCategory: 'access_blocked',
  });
}

/** 收集真实发现事件，同时保留供详情测试使用的摘要。 */
export async function readDiscovery<C, D>(
  adapter: JobSourceAdapter<C, D>,
  ctx: DiscoverContext<C>,
): Promise<{ jobs: DiscoveredJob[]; complete: Extract<DiscoveryEvent, { type: 'complete' }> }> {
  const jobs: DiscoveredJob[] = [];
  let complete: Extract<DiscoveryEvent, { type: 'complete' }> | undefined;
  for await (const event of adapter.discover(ctx)) {
    if (event.type === 'job') jobs.push(event.job);
    if (event.type === 'complete') complete = event;
  }
  if (!complete) throw new Error('Missing completion');
  return { jobs, complete };
}

/** 使用已装配目录的真实身份和配置，只替换离线传输端口。 */
export function offlineSources({
  catalog,
  registry,
}: ReturnType<typeof createFirstPartySourceComposition>): {
  context: (
    key: string,
    reply?: (request: SourceHttpRequest) => unknown,
    config?: object,
  ) => DiscoverContext<unknown>;
  discover: (key: string, ctx: DiscoverContext<unknown>) => ReturnType<typeof readDiscovery>;
  normalized: (
    key: string,
    ctx: DiscoverContext<unknown>,
    fetchDetail?: boolean,
  ) => Promise<NormalizedSourceJob['job'][]>;
} {
  function context(
    key: string,
    reply?: (request: SourceHttpRequest) => unknown,
    config: object = {},
  ): DiscoverContext<unknown> {
    const entry = catalog.find((row) => row.sources.some((source) => source.adapterKey === key));
    const source = entry?.sources.find((item) => item.adapterKey === key);
    if (!entry || !source) throw new Error('未注册的招聘入口 ' + key);
    return {
      companyId: parseId(entry.company.id, 'Company'),
      sourceId: parseId(source.id, 'JobSource'),
      config: registry.resolve(key, config).config,
      requestId: key + '-fixture',
      timeoutMs: 1000,
      signal: new AbortController().signal,
      cursor: null,
      http: sampleClient((request) => {
        if (!reply) throw new Error('意外的 HTTP 请求 ' + request.url);
        return reply(request);
      }),
    };
  }
  const discover = (key: string, ctx: DiscoverContext<unknown>): ReturnType<typeof readDiscovery> =>
    readDiscovery(registry.resolve(key, {}).adapter, ctx);

  /** 完整分区同时检查发现计数和归一化；列表自带正文时可显式跳过详情请求。 */
  async function normalized(
    key: string,
    ctx: DiscoverContext<unknown>,
    fetchDetail = true,
  ): Promise<NormalizedSourceJob['job'][]> {
    const { adapter } = registry.resolve(key, {});
    const { jobs, complete } = await discover(key, ctx);
    expect(complete).toMatchObject({ coverage: 'complete', discoveredCount: jobs.length });
    const rows = [];
    for (const discovered of jobs) {
      const detail =
        fetchDetail && adapter.fetchDetail ? await adapter.fetchDetail(discovered, ctx) : null;
      rows.push((await adapter.normalize({ discovered, detail }, ctx)).job);
    }
    return rows;
  }
  return { context, discover, normalized };
}

/** 需要验证分页顺序或逐条分类时保留全部发现事件。 */
export async function readEvents(events: AsyncIterable<DiscoveryEvent>): Promise<DiscoveryEvent[]> {
  const result: DiscoveryEvent[] = [];
  for await (const event of events) result.push(event);
  return result;
}

/** 用同一份发现结果校验标准契约、第一条有效职位的业务字段和门户链接。 */
export async function checkSource<C, D>(
  factory: () => JobSourceAdapter<C, D>,
  ctx: DiscoverContext<C>,
  ids: readonly string[],
  fixture: unknown,
  fetchDetail = false,
): Promise<{
  job: NormalizedSourceJob['job'];
  sourcePrivateJson: NormalizedSourceJob['sourcePrivateJson'];
  discovered: DiscoveredJob;
  detail: D | null;
  complete: Extract<DiscoveryEvent, { type: 'complete' }>;
}> {
  const adapter = factory();
  const { jobs, complete } = await readDiscovery(adapter, ctx);
  const discovered = jobs[0];
  if (!discovered) throw new Error('没有发现合成职位');
  const detail =
    fetchDetail && adapter.fetchDetail ? await adapter.fetchDetail(discovered, ctx) : null;
  const input = { discovered, detail };
  for (const check of defineSourceContractSuite(factory, {
    context: ctx,
    expectedExternalJobIds: ids,
    expectedCoverage: 'complete',
    normalizationCases: [input],
    fixtureText: JSON.stringify(fixture),
  }))
    await check.run();
  const { job, sourcePrivateJson } = await adapter.normalize(input, ctx);
  return { job, sourcePrivateJson, complete, discovered, detail };
}

/** 页码必须连续。真实短页、重复和官网总数波动允许完成，采样和漏页不得视作全量。 */
export function checkBrowserPages(
  collection: SourcePageCollection,
  validate: (value: SourcePageCollection) => SourcePageCollection['coverage'],
): void {
  const [first, last] = collection.pages;
  if (!first || !last) throw new Error('需要两页样本');
  const check = (pages: SourcePageCollection['pages']): string =>
    validate({ coverage: 'complete', pages });
  expect(check([last])).toBe('partial');
  expect(check([first, { ...last, page: 1 }])).toBe('partial');
  for (const change of [{ records: [] }, { records: first.records }, { total: 3 }]) {
    expect(check([first, { ...last, ...change }]), JSON.stringify(change)).toBe('complete');
  }
  expect(
    validate({
      ...collection,
      coverage: 'partial',
      diagnostics: { reason: 'sampled_pages', retryable: false },
    }),
  ).toBe('partial');
  expect(check([{ ...first, total: 0, records: [] }])).toBe('complete');
  expect(() => check([])).toThrow();
}

/** 验证 HTTP 来源的真实末页、重复页中止和有界首尾采样，保留各自请求与响应格式。 */
export async function checkHttpPages<C, D>(
  adapter: JobSourceAdapter<C, D>,
  context: (respond: (page: number) => unknown) => DiscoverContext<C>,
  respond: (start: number, count: number, total: number, page: number) => unknown,
): Promise<void> {
  for (const mode of ['short', 'empty', 'repeated', 'changed']) {
    const ctx = context((page) =>
      respond(
        mode === 'repeated' ? 0 : (page - 1) * 100,
        page === 3 ? (mode === 'empty' ? 0 : 1) : 100,
        mode === 'changed' && page > 1 ? 202 : 201,
        page,
      ),
    );
    const { complete } = await readDiscovery(adapter, ctx);
    const repeated = mode === 'repeated';
    expect(complete, mode).toMatchObject({
      coverage: repeated ? 'partial' : 'complete',
      diagnostics: { reason: repeated ? 'pagination_not_advanced' : null },
    });
  }
  for (const maximumPages of [2, 3]) {
    const calls: number[] = [];
    const ctx = context((page) => {
      calls.push(page);
      return respond((page - 1) * 100, page === 6 ? 7 : 100, 507, page);
    });
    const config = adapter.configSchema.parse({ maximumPages, pageSampling: 'first-last' });
    const { complete } = await readDiscovery(adapter, { ...ctx, config });
    expect(calls).toEqual(maximumPages === 2 ? [1, 6] : [1, 3, 6]);
    expect(complete).toMatchObject({
      coverage: 'partial',
      diagnostics: { reason: 'sampled_pages', duplicateIds: 0, totalChanged: false },
    });
  }
}

/** 合成一次匿名浏览器采集。可单独注入重定向地址、错误页码和门户诊断。 */
export function samplePage(
  rows: (request: SourcePageCollectionRequest) => SourcePageCollectionPage['records'],
  options: { page?: number; url?: string; diagnostics?: SourcePageCollection['diagnostics'] } = {},
): SourcePageClient {
  return {
    snapshot: () => Promise.reject(new Error('意外的页面快照请求')),
    collect(request) {
      const records = rows(request);
      const { page = 1, url = request.url, diagnostics } = options;
      return Promise.resolve({
        coverage: 'complete',
        pages: [{ page, url, records, total: records.length, hasNext: false, capturedAt: 1 }],
        ...(diagnostics ? { diagnostics } : {}),
      });
    },
  };
}
