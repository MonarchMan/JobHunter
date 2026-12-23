import {
  SourceError,
  type DiscoveryEvent,
  type JobSourceAdapter,
  type SourcePageClient,
} from '@jobhunter/recruitment/source-contracts';

/** 入口标签用于健康检查；非标准详情链接由调用方提供归属判定。 */
type Portal<C> = readonly [
  label: string,
  adapter: JobSourceAdapter<C, never>,
  owns?: (url: string) => boolean,
];

/** 多个门户属于同一物理来源，共用主入口的令牌额度和可信域名。 */
function sharedLimits<T extends { readonly page?: SourcePageClient }>(context: T, key: string): T {
  const page = context.page;
  const collect = page?.collect?.bind(page);
  if (!page || !collect) return context;
  const client: SourcePageClient = {
    snapshot: page.snapshot.bind(page),
    collect: (request) => collect({ ...request, rateLimitKey: key }),
  };
  return { ...context, page: client };
}

/** 合并同一招聘主体的多个完整列表入口，按官网编号去重，保留实际详情及各自的规范化规则。 */
export function mergeOfficialPortals<C>(
  first: Portal<C>,
  second: Portal<C>,
  ...others: Portal<C>[]
): JobSourceAdapter<C, never> {
  const primary = first[1];
  const key = primary.metadata.key;
  const portals = [first, second, ...others].map(([label, adapter, owns]) => {
    const prefix = adapter.metadata.canonicalEntryUrl.replace(/#\/jobs$/u, '#/job/');
    return { label, adapter, owns: owns ?? ((url: string) => url.startsWith(prefix)) };
  });
  // 合并来源共用请求范围。任一门户无法提供分类时，不能沿用首站的筛选能力。
  const { categoryId, ...base } = primary;
  const canFilter = categoryId && portals.every(({ adapter }) => adapter.categoryId);
  return {
    ...base,
    ...(canFilter ? { categoryId } : {}),
    normalize(input, context) {
      // 部分门户隐藏招聘性质，项目名的映射只在原始分区内有效。
      const owner = portals.find((portal) => portal.owns(input.discovered.sourceUrl))?.adapter;
      if (!owner) throw new SourceError('parse_changed', 'Official job portal differs.');
      return owner.normalize(input, context);
    },
    async *discover(context) {
      const shared = sharedLimits(context, key);
      const seen = new Set<string>();
      const skipped = new Map<string, Extract<DiscoveryEvent, { type: 'job' }>>();
      const completions: Extract<DiscoveryEvent, { type: 'complete' }>[] = [];
      let pages = 0;
      // 1、串行按招聘性质分流；2、按官方身份合并，不改写实际详情入口。
      for (const { adapter } of portals) {
        let complete = false;
        for await (const event of adapter.discover(shared)) {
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
          throw new SourceError('parse_changed', 'Official portal completion is missing.');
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
      const shared = sharedLimits(context, key);
      const checks = [];
      for (const { label, adapter } of portals) {
        const report = await adapter.healthCheck(shared);
        checks.push({
          ...report,
          signals: report.signals.map((signal) => ({ ...signal, key: label + '.' + signal.key })),
        });
      }
      return {
        status: checks.some((c) => c.status === 'unhealthy')
          ? 'unhealthy'
          : checks.some((c) => c.status === 'degraded')
            ? 'degraded'
            : 'healthy',
        checkedAt: Math.max(...checks.map((c) => c.checkedAt)),
        latencyMs: checks.reduce((sum, c) => sum + c.latencyMs, 0),
        signals: checks.flatMap((c) => c.signals),
        errorCategory: checks.find((c) => c.errorCategory)?.errorCategory ?? null,
      };
    },
  };
}
