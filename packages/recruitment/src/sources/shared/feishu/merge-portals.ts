import {
  SourceError,
  type DiscoveryEvent,
  type JobSourceAdapter,
} from '@jobhunter/recruitment/source-contracts';
import type { ScriptedConfig } from '../scripted/schemas.js';

/** 同一飞书招聘主体下，多个门户共用的职位编号只发布一次，各自沿用实际分区的规范化规则。 */
export function mergeFeishuPortals(
  [primaryLabel, primary]: [string, JobSourceAdapter<ScriptedConfig, never>],
  [secondaryLabel, secondary]: [string, JobSourceAdapter<ScriptedConfig, never>],
): JobSourceAdapter<ScriptedConfig, never> {
  const secondaryPath = new URL(secondary.metadata.canonicalEntryUrl).pathname.replace(
    /\/list\/?$/u,
    '/',
  );
  return {
    ...primary,
    normalize(input, context) {
      // 部分门户隐藏招聘性质，项目名的映射只在原始分区内有效。
      const path = new URL(input.discovered.sourceUrl).pathname;
      const owner = path.startsWith(secondaryPath) ? secondary : primary;
      return owner.normalize(input, context);
    },
    async *discover(context) {
      const seen = new Set<string>();
      const skipped = new Map<string, Extract<DiscoveryEvent, { type: 'job' }>>();
      const completions: Extract<DiscoveryEvent, { type: 'complete' }>[] = [];
      let pages = 0;
      // 1、串行按招聘性质分流；2、按官方身份合并，不改写实际详情入口。
      for (const adapter of [primary, secondary]) {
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
        if (!complete)
          throw new SourceError('parse_changed', 'Feishu portal completion is missing.');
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
      const first = await primary.healthCheck(context);
      const second = await secondary.healthCheck(context);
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
          ...first.signals.map((s) => ({ ...s, key: `${primaryLabel}.${s.key}` })),
          ...second.signals.map((s) => ({ ...s, key: `${secondaryLabel}.${s.key}` })),
        ],
        errorCategory: first.errorCategory ?? second.errorCategory,
      };
    },
  };
}
