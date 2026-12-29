import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AsyncSemaphore } from '@jobhunter/common/tasks';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { describe, expect, it, vi, onTestFinished } from 'vitest';
import {
  AdapterRegistry,
  SourceError,
  type JobSourceAdapter,
} from '../../src/source-core/index.js';
import { composeSourceRuntime, type SourceComposition } from '../../src/sources/catalog/runtime.js';
import { fixtureIndustry } from '../fixtures/industry-packages.js';
import { runAcceptance } from './run.js';
import { parseSelection } from './selection.js';

const selection = parseSelection(['--industry', 'demo']);

/** 使用关闭的合成行业，走实际任务队列与 SQLite，仅替换官网返回。 */
async function fixture(): Promise<{
  workspace: { workspaceRoot: string; environment: Record<string, string> };
  composition: SourceComposition;
  adapter: JobSourceAdapter;
}> {
  const root = await createTemporaryDataRoot('jh-acceptance-');
  onTestFinished(() => root.cleanup());
  const runtime = fixtureIndustry('demo', 61);
  const composition = composeSourceRuntime([
    { ...runtime, manifest: { ...runtime.manifest, enabledByDefault: false } },
  ]);
  const { adapter } = composition.registry.resolve('demo.intern', {});
  const registry = new AdapterRegistry();
  const workspace = { workspaceRoot: root.path, environment: {} };
  return { workspace, composition: { ...composition, registry }, adapter };
}

/** 复用同一真实列表协议，仅替换延后详情的返回值。 */
function deferDetails(
  composition: SourceComposition,
  adapter: JobSourceAdapter,
  fetchDetail: NonNullable<JobSourceAdapter['fetchDetail']>,
): void {
  const { metadata } = adapter;
  composition.registry.register({
    ...adapter,
    metadata: { ...metadata, capabilities: { ...metadata.capabilities, detail: 'deferred' } },
    fetchDetail,
  });
}

/** 验收失败后也能从隔离目录取到最后执行的来源和任务。 */
function events(path: string): unknown[] {
  return readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as unknown);
}

describe('官网行业同步验收入口', () => {
  it.each([
    { name: '仅设置招聘平台间隔', official: undefined, override: undefined, expected: undefined },
    { name: '读取官网间隔', official: 12000, override: undefined, expected: 12000 },
    { name: '进程环境优先', official: 12000, override: '15000', expected: 15000 },
    { name: '显式零值沿用来源策略', official: 12000, override: '0', expected: undefined },
  ])('$name 时按正式 Worker 的来源预算发送请求', async ({ official, override, expected }) => {
    const { workspace, composition, adapter } = await fixture();
    const data = join(workspace.workspaceRoot, 'runtime');
    mkdirSync(data);
    writeFileSync(join(workspace.workspaceRoot, '.env'), 'DATA_ROOT=./runtime');
    const toml = ['[platform]', 'requestIntervalMs = 5000'];
    if (official !== undefined) toml.push('[official]', 'requestIntervalMs = ' + String(official));
    writeFileSync(join(data, 'config.toml'), toml.join('\n'));
    if (override !== undefined) workspace.environment.OFFICIAL_REQUEST_INTERVAL_MS = override;

    // 只替换传输结果，直接核对限流参数，避免依赖实际等待时间。
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({}));
    const requests = vi.spyOn(AsyncSemaphore.prototype, 'run');
    composition.registry.register({
      ...adapter,
      async *discover(context) {
        await context.http.request({
          sourceKey: adapter.metadata.key,
          requestId: context.requestId,
          url: adapter.metadata.canonicalEntryUrl,
          allowedHosts: adapter.metadata.officialHosts,
          signal: context.signal,
          responseType: 'json',
        });
        yield* adapter.discover(context);
      },
    });
    await runAcceptance(composition, { ...selection, rounds: 1 }, workspace);
    const source = requests.mock.calls.find(([, , policy]) => policy?.key === 'demo.intern')?.[2];
    expect(source).toMatchObject({ requestsPerMinute: 7, burst: 1 });
    expect(source?.minimumIntervalMs).toBe(expected);
    expect(readdirSync(data)).toEqual(['config.toml']);
  });

  it('官网间隔非法时在创建验收库和发出请求前失败', async () => {
    const { workspace, composition, adapter } = await fixture();
    composition.registry.register(adapter);
    workspace.environment.OFFICIAL_REQUEST_INTERVAL_MS = '60001';
    await expect(runAcceptance(composition, selection, workspace)).rejects.toThrow();
    expect(readdirSync(workspace.workspaceRoot)).toEqual([]);
  });

  it('两轮使用同一隔离库，重复 ID 只补一次详情，重新调用时创建新库', async () => {
    const { workspace, composition, adapter } = await fixture();
    const fetchDetail = vi.fn(() => Promise.resolve({ body: 'private-detail' }));
    deferDetails(composition, adapter, fetchDetail);
    const first = await runAcceptance(composition, selection, workspace);
    expect(fetchDetail).toHaveBeenCalledTimes(1);
    expect(events(first)).toMatchObject([
      { event: 'run', sources: 1, rounds: 2 },
      { event: 'start', round: 1 },
      { event: 'detail' },
      { event: 'passed', stored: 1, observed: 1, details: [{ completed: 1 }] },
      { event: 'start', round: 2 },
      {
        event: 'passed',
        stats: { created: 0 },
        details: [],
        cachedDetails: 1,
        changes: { retained: 1 },
      },
      { event: 'complete' },
    ]);
    expect(readFileSync(first, 'utf8')).not.toContain('private-detail');
    expect(await runAcceptance(composition, selection, workspace)).not.toBe(first);
    expect(fetchDetail).toHaveBeenCalledTimes(2);
  });

  it.each(['missing', 'closed'] as const)('延后详情 %s 只计跳过', async (kind) => {
    const { workspace, composition, adapter } = await fixture();
    const fetchDetail = vi.fn(({ externalJobId }: { externalJobId: string }) =>
      kind === 'missing'
        ? Promise.resolve({ body: '暂无' })
        : Promise.reject(new SourceError('not_found', '下架', { closedJobId: externalJobId })),
    );
    composition.registry.register({
      ...adapter,
      metadata: {
        ...adapter.metadata,
        capabilities: { ...adapter.metadata.capabilities, detail: 'deferred' },
      },
      fetchDetail,
      async normalize(input, context) {
        const result = await adapter.normalize(input, context);
        return input.detail ? { ...result, missingOfficialBody: true } : result;
      },
    });
    const path = await runAcceptance(composition, selection, workspace);
    const report = events(path);
    expect(fetchDetail).toHaveBeenCalledTimes(2);
    for (const row of [report[3], report[6]]) {
      expect(row).toMatchObject({
        event: 'passed',
        cachedDetails: 0,
        details: [
          {
            completed: 0,
            skippedMissingOfficialBody: kind === 'missing' ? 1 : 0,
            closed: kind === 'closed' ? 1 : 0,
          },
        ],
      });
    }
  });

  it.each(['partial', 'rate_limited'] as const)('遇到 %s 立即停止并保留证据', async (failure) => {
    const { workspace, composition, adapter } = await fixture();
    composition.registry.register({
      ...adapter,
      async *discover() {
        await Promise.resolve();
        if (failure === 'rate_limited') throw new SourceError(failure, 'private-response');
        yield {
          type: 'complete',
          coverage: 'partial',
          cursor: null,
          pages: 1,
          discoveredCount: 0,
        };
      },
    });
    await expect(runAcceptance(composition, selection, workspace)).rejects.toThrow();
    const parent = join(workspace.workspaceRoot, 'var', 'source-acceptance');
    const [directory] = readdirSync(parent);
    if (!directory) throw new Error('验收未保留运行目录。');
    const path = join(parent, directory, 'report.jsonl');
    expect(events(path)).toMatchObject([
      { event: 'run' },
      { event: 'start', source: 'demo.intern', round: 1 },
      { event: 'failed' },
    ]);
    expect(readFileSync(path, 'utf8')).not.toContain('private-response');
  });
});
