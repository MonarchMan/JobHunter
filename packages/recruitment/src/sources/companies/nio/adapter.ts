import {
  SourceError,
  type DiscoveryEvent,
  type JobSourceAdapter,
} from '@jobhunter/recruitment/source-contracts';
import { createFeishuChannelAdapter } from '../../shared/feishu/adapter.js';
import type { ScriptedConfig } from '../../shared/scripted/schemas.js';

/** 蔚来实习分布在两个公开门户；同一官方 ID 只发布一次，所有入口共同决定覆盖状态。 */
export function createNioInternAdapter(): JobSourceAdapter<ScriptedConfig, never> {
  const create = (portal: string): JobSourceAdapter<ScriptedConfig, never> =>
    createFeishuChannelAdapter({
      company: { slug: 'nio', name: '蔚来' },
      direction: 'functionCategory',
      channel: 'intern',
      entryUrl: `https://nio.jobs.feishu.cn/${portal}/position/list`,
    });
  const campus = create('campus');
  const social = create('index');
  return {
    ...campus,
    async *discover(context) {
      const seen = new Set<string>();
      const skipped = new Map<string, Extract<DiscoveryEvent, { type: 'job' }>>();
      const completions: Extract<DiscoveryEvent, { type: 'complete' }>[] = [];
      let pages = 0;
      // 1、串行读取门户并筛选实习；2、按官方身份合并，不改写实际详情入口。
      for (const adapter of [campus, social]) {
        let complete = false;
        for await (const event of adapter.discover(context)) {
          if (event.type === 'job') {
            const id = event.job.externalJobId;
            // 空正文先暂存；另一个门户若有有效正文，只有正常发现事件会发布。
            if (event.job.skip) {
              if (!seen.has(id)) skipped.set(id, event);
              seen.add(id);
              continue;
            }
            if (seen.has(id) && !skipped.delete(id)) continue;
            seen.add(id);
            yield event;
          } else if (event.type === 'page') {
            yield { ...event, page: ++pages, discoveredCount: seen.size };
          } else {
            complete = true;
            completions.push(event);
          }
        }
        if (!complete) throw new SourceError('parse_changed', 'NIO portal completion is missing.');
      }
      yield* skipped.values();
      // 3、任一入口不完整即保留部分覆盖；跨门户重复不影响覆盖可靠性。
      const complete = completions.every((event) => event.coverage === 'complete');
      yield {
        type: 'complete',
        coverage: complete ? 'complete' : 'partial',
        cursor: null,
        pages,
        discoveredCount: seen.size,
        diagnostics: {
          reason:
            completions.find((event) => event.diagnostics?.reason)?.diagnostics?.reason ??
            (complete ? null : 'incomplete_portal'),
          retryable: completions.some((event) => event.diagnostics?.retryable),
          expectedCount: null,
          totalChanged: completions.some((event) => event.diagnostics?.totalChanged),
          absenceReliable:
            complete && completions.every((event) => event.diagnostics?.absenceReliable === true),
        },
      };
    },
    async healthCheck(context) {
      const first = await campus.healthCheck(context);
      const second = await social.healthCheck(context);
      return {
        status:
          first.status === 'unhealthy' || second.status === 'unhealthy'
            ? 'unhealthy'
            : first.status === 'degraded' || second.status === 'degraded'
              ? 'degraded'
              : 'healthy',
        checkedAt: second.checkedAt,
        latencyMs: first.latencyMs + second.latencyMs,
        signals: [
          ...first.signals.map((s) => ({ ...s, key: `campus.${s.key}` })),
          ...second.signals.map((s) => ({ ...s, key: `social.${s.key}` })),
        ],
        errorCategory: first.errorCategory ?? second.errorCategory,
      };
    },
  };
}
