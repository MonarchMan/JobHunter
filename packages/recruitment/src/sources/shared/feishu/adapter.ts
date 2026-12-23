import { categoryAncestors } from './category-ancestors.js';
import { z } from 'zod';
import {
  SourceError,
  type JobSourceAdapter,
  type SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import type { ScriptedConfig } from '../scripted/schemas.js';
import { createScriptedAdapter } from '../scripted/adapter.js';
import { createInlineChannelViewAdapter } from '../channel-view/index.js';
import { officialSyncPageSize } from '../../catalog/official-page-size.js';
import type { SourceChannel } from '../../catalog/types.js';

/** 飞书门户的公开职位字段；不保留投递状态、跟踪配置或会话数据。 */
const recordSchema = z.object({
  id: z.string().regex(/^\d+$/),
  title: z.string().trim().min(1),
  description: z.string().nullish(),
  // 部分官方职位把要求合并进 description，独立 requirement 可为空，不补造内容。
  requirement: z.string().nullish(),
  job_subject: z
    .object({ name: z.object({ zh_cn: z.string() }) })
    .nullish()
    .catch(null),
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

const identitySchema = recordSchema.pick({
  id: true,
  detailUrl: true,
  recruit_type: true,
  job_subject: true,
});

/** 招聘类型只依赖官方字段或已验证门户回退；无法归类时不能假定为非目标岗位。 */
function recruitmentCategory(
  row: z.infer<typeof identitySchema>,
  fallback?: 'internship' | 'campus' | 'social',
  subjects?: Pick<ReadonlyMap<string, 'internship' | 'campus'>, 'get'>,
): 'internship' | 'campus' | 'social' {
  const type = row.recruit_type;
  // 1、部分混合校园门户隐藏招聘性质，只有该企业核实过的项目名才足以分流。
  if (!type && subjects && !fallback) {
    const mapped = subjects.get(row.job_subject?.name.zh_cn ?? '');
    if (!mapped) throw new SourceError('parse_changed', 'Feishu recruitment project is unknown.');
    return mapped;
  }
  // 2、实习优先于父级校招；正式职位使用父类；无类型时使用已验证分区。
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
  /** 同一逻辑渠道跨多个官网分区时使用各自的稳定来源键。 */
  key?: string;
  company: { slug: string; name: string };
  channel: SourceChannel;
  entryUrl: string;
  direction?: 'category' | 'functionCategory';
  recruitment?: SourcePageCollectionRequest['feishuRecruitment'];
  portalCategory?: 'internship' | 'campus' | 'social';
  subjects?: Pick<ReadonlyMap<string, 'internship' | 'campus'>, 'get'>;
  /** 官网共用同一列表时按每条官方类型入库，只采一次。 */
  mixedList?: boolean;
}): JobSourceAdapter<ScriptedConfig, never> {
  const key = input.key ?? `${input.company.slug}.${input.channel}`;
  const { direction } = input;
  const portal = new URL(input.entryUrl);
  // 分区依赖路径，职位类别筛选、页码和末尾斜杠不会改变门户归属。
  const assertPageUrl = (url: string): void => {
    const actual = URL.parse(url);
    if (
      actual?.origin !== portal.origin ||
      actual.pathname.replace(/\/$/u, '') !== portal.pathname.replace(/\/$/u, '')
    )
      throw new SourceError('parse_changed', 'Feishu list moved to another recruitment portal.');
  };
  const base = (): JobSourceAdapter<ScriptedConfig, never> =>
    createScriptedAdapter({
      key,
      company: input.company,
      recruitmentType: 'mixed',
      entryUrl: input.entryUrl,
      hosts: [portal.hostname],
      transport: 'browser',
      browser: {
        ...(direction ? { direction } : {}),
        ...(input.recruitment ? { feishuRecruitment: input.recruitment } : {}),
        ...(input.portalCategory || input.subjects ? { assertPageUrl } : {}),
        listEndpointPath: '/api/v1/search/job/posts',
        responseShape: 'ats-job-posts',
        minimumRequestIntervalMs: 1000,
        pageSize: officialSyncPageSize,
        operationTimeoutMs: 300_000,
        identifyCategory(record) {
          const row = identitySchema.safeParse(record);
          return row.success
            ? recruitmentCategory(row.data, input.portalCategory, input.subjects)
            : null;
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
              input.subjects,
            ),
          };
        },
      },
      recordSchema: {
        parse(value) {
          const r = recordSchema.parse(value);
          const category = recruitmentCategory(r, input.portalCategory, input.subjects);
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
    ...(direction === 'category' ? { categoryAncestors } : {}),
    metadata: { ...adapter.metadata, defaultRateLimit: { requestsPerMinute: 60, burst: 1 } },
  };
}
