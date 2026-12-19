import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { describe, expect, it, vi } from 'vitest';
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
function fixture(): { composition: SourceComposition; adapter: JobSourceAdapter } {
  const runtime = fixtureIndustry('demo', 61);
  const composition = composeSourceRuntime([
    { ...runtime, manifest: { ...runtime.manifest, enabledByDefault: false } },
  ]);
  const { adapter } = composition.registry.resolve('demo.intern', {});
  const registry = new AdapterRegistry();
  return { composition: { ...composition, registry }, adapter };
}

/** 验收失败后也能从隔离目录取到最后执行的来源和任务。 */
function events(path: string): unknown[] {
  return readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as unknown);
}

describe('官网行业同步验收入口', () => {
  it('两轮使用同一隔离库，重复 ID 只补一次详情，重新调用时创建新库', async () => {
    const root = await createTemporaryDataRoot('jh-acceptance-');
    try {
      const { composition, adapter } = fixture();
      const fetchDetail = vi.fn(() => Promise.resolve({ body: 'private-detail' }));
      composition.registry.register({
        ...adapter,
        metadata: {
          ...adapter.metadata,
          capabilities: { ...adapter.metadata.capabilities, detail: 'deferred' },
        },
        fetchDetail,
      });
      const first = await runAcceptance(composition, selection, root.path);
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
      expect(await runAcceptance(composition, selection, root.path)).not.toBe(first);
      expect(fetchDetail).toHaveBeenCalledTimes(2);
    } finally {
      await root.cleanup();
    }
  });

  it.each(['missing', 'closed'] as const)('延后详情 %s 只计跳过', async (kind) => {
    const root = await createTemporaryDataRoot('jh-acceptance-');
    try {
      const { composition, adapter } = fixture();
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
      const path = await runAcceptance(composition, selection, root.path);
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
    } finally {
      await root.cleanup();
    }
  });

  it('第二轮官网已空时分开报告库存和本轮观察', async () => {
    const root = await createTemporaryDataRoot('jh-acceptance-');
    try {
      const { composition, adapter } = fixture();
      let round = 0;
      composition.registry.register({
        ...adapter,
        async *discover(context) {
          if (++round === 1) {
            yield* adapter.discover(context);
            return;
          }
          yield {
            type: 'complete',
            coverage: 'complete',
            cursor: null,
            pages: 1,
            discoveredCount: 0,
            diagnostics: { reason: null, retryable: false, absenceReliable: true },
          };
        },
      });
      const path = await runAcceptance(composition, selection, root.path);
      expect(events(path).at(-2)).toMatchObject({
        event: 'passed',
        stored: 1,
        observed: 0,
        changes: { added: 0, missing: 1, retained: 0 },
      });
    } finally {
      await root.cleanup();
    }
  });

  it.each(['partial', 'rate_limited'] as const)('遇到 %s 立即停止并保留证据', async (failure) => {
    const root = await createTemporaryDataRoot('jh-acceptance-');
    try {
      const { composition, adapter } = fixture();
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
      await expect(runAcceptance(composition, selection, root.path)).rejects.toThrow();
      const [directory] = readdirSync(root.path);
      if (!directory) throw new Error('验收未保留运行目录。');
      const path = join(root.path, directory, 'report.jsonl');
      expect(events(path)).toMatchObject([
        { event: 'run' },
        { event: 'start', source: 'demo.intern', round: 1 },
        { event: 'failed' },
      ]);
      expect(readFileSync(path, 'utf8')).not.toContain('private-response');
    } finally {
      await root.cleanup();
    }
  });
});
