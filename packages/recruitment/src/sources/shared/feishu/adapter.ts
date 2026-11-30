import { z } from 'zod';
import { SourceError, type JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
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
            if (!r.description?.trim() && !r.requirement?.trim())
              throw new SourceError('parse_changed', 'Feishu official full text is missing.');
            const type = r.recruit_type;
            // 1、实习优先于父级校招；2、正式职位使用父类；3、无类型时仅允许已验证独立门户。
            const category =
              type?.id === '202' || type?.name === '实习'
                ? 'internship'
                : type?.parent?.id === '2'
                  ? 'campus'
                  : type?.parent?.id === '1'
                    ? 'social'
                    : !type
                      ? input.portalCategory
                      : undefined;
            if (!category)
              throw new SourceError('parse_changed', 'Feishu recruitment category is unknown.');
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
      // 官网也会发布正文为空的卡片。跳过这些记录，但显式报告部分覆盖，禁止据此下架旧职位。
      yield* adapter.discover({
        ...context,
        page: {
          ...client,
          collect: async (request) => {
            const collection = await collect(request);
            let missing = 0;
            const pages = collection.pages.map((page) => ({
              ...page,
              records: page.records.filter((value) => {
                const row = recordSchema.parse(value);
                if (row.description?.trim() || row.requirement?.trim()) return true;
                missing++;
                return false;
              }),
            }));
            return {
              ...collection,
              pages,
              ...(missing
                ? {
                    coverage: 'partial' as const,
                    diagnostics: {
                      ...collection.diagnostics,
                      reason: 'missing_official_body',
                      retryable: false,
                      absenceReliable: false,
                    },
                  }
                : {}),
            };
          },
        },
      });
    },
  };
}
