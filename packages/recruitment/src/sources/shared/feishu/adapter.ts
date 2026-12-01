import { z } from 'zod';
import {
  SourceError,
  type JobSourceAdapter,
  type SourcePageCollectionPage,
} from '@jobhunter/recruitment/source-contracts';
import type { ScriptedConfig } from '../scripted/schemas.js';
import { createScriptedAdapter } from '../scripted/adapter.js';
import { createInlineChannelViewAdapter } from '../channel-view/index.js';
import type { SourceChannel } from '../../catalog/types.js';

/** 飞书门户的公开职位字段；不保留投递状态、跟踪配置或会话数据。 */
const recordSchema = z.object({
  id: z.string().regex(/^\d+$/),
  title: z.string().trim().min(1),
  description: z.string().nullish(),
  // 部分官方职位把要求合并进 description，独立 requirement 可为空，不补造内容。
  requirement: z.string().nullish(),
  detailUrl: z.url({ protocol: /^https$/ }),
  recruit_type: z
    .object({
      id: z.string(),
      name: z.string(),
      parent: z.object({ id: z.string(), name: z.string() }).nullish(),
    })
    .nullish(),
  city_list: z.array(z.object({ name: z.string() })).nullish(),
  job_function: z.object({ name: z.string() }).nullish(),
  job_category: z.object({ name: z.string() }).nullish(),
  publish_time: z.number().int().nonnegative().nullish(),
});

/** 招聘类型只依赖官方字段或已验证门户回退；无法归类时不能假定为非目标岗位。 */
function recruitmentCategory(
  row: z.infer<typeof recordSchema>,
  fallback?: 'internship' | 'campus' | 'social',
): 'internship' | 'campus' | 'social' {
  const type = row.recruit_type;
  // 1、实习优先于父级校招；2、正式职位使用父类；3、无类型时使用已验证分区。
  const category =
    type?.id === '202' || type?.name === '实习'
      ? 'internship'
      : type?.parent?.id === '2'
        ? 'campus'
        : type?.parent?.id === '1'
          ? 'social'
          : !type
            ? fallback
            : undefined;
  if (!category) throw new SourceError('parse_changed', 'Feishu recruitment category is unknown.');
  return category;
}

/** 正常浏览器生成官网请求签名；按官方招聘性质筛选，独立门户仅在类型缺失时提供分区依据。 */
export function createFeishuChannelAdapter(input: {
  company: { slug: string; name: string };
  channel: SourceChannel;
  entryUrl: string;
  portalCategory?: 'internship' | 'campus' | 'social';
}): JobSourceAdapter<ScriptedConfig, never> {
  const key = `${input.company.slug}.${input.channel}`;
  const adapter = createInlineChannelViewAdapter({
    key,
    channel: input.channel,
    base: () =>
      createScriptedAdapter({
        key,
        company: input.company,
        recruitmentType: 'mixed',
        entryUrl: input.entryUrl,
        hosts: [new URL(input.entryUrl).hostname],
        transport: 'browser',
        browser: {
          listEndpointPath: '/api/v1/search/job/posts',
          responseShape: 'ats-job-posts',
          minimumRequestIntervalMs: 1000,
          pageSize: 100,
          operationTimeoutMs: 300_000,
        },
        recordSchema: {
          parse(value) {
            const r = recordSchema.parse(value);
            const category = recruitmentCategory(r, input.portalCategory);
            if (!r.description?.trim() && !r.requirement?.trim())
              throw new SourceError('parse_changed', 'Feishu official full text is missing.');
            return {
              ...r,
              id: r.id,
              title: r.title,
              description: r.description,
              requirement: r.requirement,
              detailUrl: r.detailUrl,
              employmentType: { internship: '实习', campus: '校招', social: '社招' }[category],
              workLocations: r.city_list?.map((v) => v.name) ?? [],
              jobFamily: r.job_function?.name ?? r.job_category?.name ?? null,
              publish_time: r.publish_time ?? null,
            };
          },
        },
        request: () => {
          throw new SourceError(
            'access_blocked',
            'Feishu requires a normal anonymous browser session.',
          );
        },
      }),
  });
  return {
    ...adapter,
    metadata: { ...adapter.metadata, defaultRateLimit: { requestsPerMinute: 60, burst: 1 } },
    async *discover(context) {
      const client = context.page;
      const collect = client?.collect;
      if (!client || !collect) {
        yield* adapter.discover(context);
        return;
      }
      const targetCategory = input.channel === 'intern' ? 'internship' : input.channel;
      const coverageState = { absenceReliable: false };
      // 1、在过滤前验证门户原始计数；2、正文缺失只归属对应逻辑渠道。
      for await (const event of adapter.discover({
        ...context,
        page: {
          ...client,
          collect: async (request) => {
            const collection = await collect(request);
            let missing = 0;
            const seen = new Set<string>();
            let duplicate = false;
            let total: number | null = null;
            let totalChanged = collection.diagnostics?.totalChanged ?? false;
            const pages: SourcePageCollectionPage[] = [];
            for (const page of collection.pages) {
              const records: Record<string, unknown>[] = [];
              for (const value of page.records) {
                const row = recordSchema.parse(value);
                const category = recruitmentCategory(row, input.portalCategory);
                duplicate ||= seen.has(row.id);
                seen.add(row.id);
                if (row.description?.trim() || row.requirement?.trim()) records.push(value);
                else if (category === targetCategory) missing++;
              }
              pages.push({ ...page, records });
              if (page.total === null) continue;
              total ??= page.total;
              totalChanged ||= total !== page.total;
            }
            coverageState.absenceReliable =
              collection.coverage === 'complete' &&
              collection.diagnostics?.absenceReliable !== false &&
              !duplicate &&
              !totalChanged &&
              seen.size === total &&
              missing === 0;
            return {
              ...collection,
              pages,
              ...(missing || duplicate
                ? {
                    coverage: 'partial' as const,
                    diagnostics: {
                      ...collection.diagnostics,
                      reason:
                        collection.diagnostics?.reason ??
                        (duplicate ? 'duplicate_ids' : 'missing_official_body'),
                      retryable: collection.diagnostics?.retryable ?? false,
                      absenceReliable: false,
                    },
                  }
                : {}),
            };
          },
        },
      })) {
        // 3、共享适配器只看过滤后记录；可靠缺失必须改用原始门户计数和本渠道正文结果。
        yield event.type === 'complete'
          ? {
              ...event,
              diagnostics: {
                reason: null,
                retryable: false,
                ...event.diagnostics,
                absenceReliable: coverageState.absenceReliable && event.coverage === 'complete',
              },
            }
          : event;
      }
    },
  };
}
