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
  job_function: z.object({ name: z.string(), id: z.string().nullish().catch(null) }).nullish(),
  job_category: z.object({ name: z.string(), id: z.string().nullish().catch(null) }).nullish(),
  publish_time: z.number().int().nonnegative().nullish(),
});

const identitySchema = recordSchema.pick({ id: true, detailUrl: true, recruit_type: true });

/** 招聘类型只依赖官方字段或已验证门户回退；无法归类时不能假定为非目标岗位。 */
function recruitmentCategory(
  row: z.infer<typeof identitySchema>,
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

/** 同一 ATS 的职能和职位类别控件并不通用。未核实的租户仍走原入口。 */
const directions = new Map<string, 'category' | 'functionCategory'>([
  ['xpeng', 'category'],
  ['momenta', 'category'],
  ['dewu', 'functionCategory'],
  ['ecoflow', 'functionCategory'],
  ['nio', 'functionCategory'],
]);

/** 正常浏览器生成官网请求签名；按官方招聘性质筛选，独立门户仅在类型缺失时提供分区依据。 */
export function createFeishuChannelAdapter(input: {
  company: { slug: string; name: string };
  channel: SourceChannel;
  entryUrl: string;
  portalCategory?: 'internship' | 'campus' | 'social';
  /** 官网共用同一列表时按每条官方类型入库，只采一次。 */
  mixedList?: boolean;
}): JobSourceAdapter<ScriptedConfig, never> {
  const key = `${input.company.slug}.${input.channel}`;
  const direction = directions.get(input.company.slug);
  const base = (): JobSourceAdapter<ScriptedConfig, never> =>
    createScriptedAdapter({
      key,
      company: input.company,
      recruitmentType: 'mixed',
      entryUrl: input.entryUrl,
      hosts: [new URL(input.entryUrl).hostname],
      transport: 'browser',
      browser: {
        ...(direction ? { direction } : {}),
        listEndpointPath: '/api/v1/search/job/posts',
        responseShape: 'ats-job-posts',
        minimumRequestIntervalMs: 1000,
        pageSize: 100,
        operationTimeoutMs: 300_000,
        identifyCategory(record) {
          const row = identitySchema.safeParse(record);
          return row.success ? recruitmentCategory(row.data, input.portalCategory) : null;
        },
        skipRecord(record) {
          // 原始分页包含空正文记录；只跳过内容处理，避免把已见 ID 当成缺失。
          if (
            (typeof record.description === 'string' && record.description.trim()) ||
            (typeof record.requirement === 'string' && record.requirement.trim())
          )
            return undefined;
          return {
            reason: 'missing_official_body',
            recruitmentCategory: recruitmentCategory(
              recordSchema.parse(record),
              input.portalCategory,
            ),
          };
        },
      },
      recordSchema: {
        parse(value) {
          const r = recordSchema.parse(value);
          const category = recruitmentCategory(r, input.portalCategory);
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
    });
  const adapter = input.mixedList
    ? base()
    : createInlineChannelViewAdapter({ key, channel: input.channel, base });
  return {
    ...adapter,
    metadata: { ...adapter.metadata, defaultRateLimit: { requestsPerMinute: 60, burst: 1 } },
  };
}
