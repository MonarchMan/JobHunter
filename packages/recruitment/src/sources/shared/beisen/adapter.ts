import { z } from 'zod';
import { convert } from 'html-to-text';
import { isPlaceholderAtsBody } from '../normalization/ats-job-body.js';
import { SourceError, type JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import { officialSyncPageSize } from '../../catalog/official-page-size.js';
import type { SourceChannel } from '../../catalog/types.js';
import { createInlinePagedJsonAdapter } from '../paged-json/adapter.js';
import { createInlineChannelViewAdapter } from '../channel-view/index.js';
import { parsePublic } from '../required-json/adapter.js';
import type { BeisenPortalSource } from '../../catalog/definitions/beisen.js';

const configSchema = z.object({}).strict();
const optionalText = z
  .string()
  .trim()
  .nullish()
  .transform((value) => (value === '' ? null : (value ?? null)));
const jobSchema = z.object({
  Id: z.uuid(),
  JobAdName: z.string().trim().min(1),
  CategoryId: z.string().min(1),
  ClassificationOne: optionalText.catch(null),
  Classification4: optionalText.catch(null),
  Org: optionalText,
  LocNames: z.array(z.string()),
  Duty: z.string().nullish(),
  Require: z.string().nullish(),
  Kind: optionalText,
  Degree: optionalText,
  ChangeDate: z.string().nullish(),
});
const identitySchema = jobSchema.pick({ Id: true, CategoryId: true });
const mixedIdentity = identitySchema.extend({
  Kind: z.enum(['实习', '全职', '兼职']),
  CategoryId: z.enum(['1', '2']),
});
const otherCampusIdentity = identitySchema.extend({
  Kind: z.literal('其他'),
  CategoryId: z.literal('2'),
});
const titledIdentity = mixedIdentity.extend({
  CategoryId: z.enum(['1', '3']),
  JobAdName: jobSchema.shape.JobAdName,
});

/** 混合入口中非实习职位仍归属原项目。拒绝未知类型，避免推断其他渠道的岗位消失。 */
function mixedCategory(
  value: unknown,
  portal: BeisenPortalSource,
): 'internship' | 'campus' | 'social' {
  // 广和通的实习专栏、社招实习和标为全职的实习生共同构成实习渠道。招聘专员等不匹配。
  if (portal.internRoleSuffix) {
    const row = parsePublic(titledIdentity, value);
    return row.CategoryId === '3' || row.Kind === '实习' || /实习生\(J\d+\)$/u.test(row.JobAdName)
      ? 'internship'
      : 'social';
  }
  if (portal.allowOtherCampusKind && otherCampusIdentity.safeParse(value).success) return 'campus';
  const { Kind, CategoryId } = parsePublic(mixedIdentity, value);
  if (Kind === '实习') return 'internship';
  return CategoryId === '2' ? 'campus' : 'social';
}

/** 北森列表提供完整正文与官方分类；独立来源 key 同时用于注册和限流，避免同渠道多入口冲突。 */
export function createBeisenManufacturingAdapter(
  company: { slug: string; name: string },
  host: string,
  channel: SourceChannel,
  options: {
    sourceKey?: string;
    portal?: BeisenPortalSource;
    direction?: 'ClassificationOne';
  } = {},
): JobSourceAdapter<Record<string, never>, never> {
  const { sourceKey = `${company.slug}.${channel}`, portal } = options;
  const categoryId = channel === 'intern' ? '3' : channel === 'campus' ? '2' : '1';
  // 实习由社会职位页面的官方招聘类别筛选，不能伪造不存在的 /intern 页面。
  const categories = portal?.categories ?? [categoryId];
  const route = portal?.route ?? (channel === 'campus' ? 'campus' : 'social');
  const entryUrl = `https://${host}${portal?.entryPath ?? `/${route}/jobs`}`;
  const detailUrl = (row: z.infer<typeof identitySchema>): string =>
    `https://${host}/${portal?.detailRouteByCategory?.[row.CategoryId] ?? route}/detail?jobAdId=${row.Id}`;
  const direction = portal?.direction ?? options.direction;
  const list = createInlinePagedJsonAdapter({
    metadata: {
      key: sourceKey,
      version: '1.0.0',
      company,
      recruitmentType: channel === 'social' ? 'social' : 'campus',
      canonicalEntryUrl: entryUrl,
      officialHosts: [host],
      capabilities: { detail: 'inline', pagination: 'page', transport: 'json' },
      defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema,
    allowEmptyList: portal !== undefined,
    pageSize: () => officialSyncPageSize,
    request: ({ page, requestId, signal, timeoutMs, categoryIds }) => ({
      sourceKey,
      requestId,
      signal,
      timeoutMs,
      url: `https://${host}/api/Jobad/GetJobAdPageList`,
      allowedHosts: [host],
      method: 'POST',
      responseType: 'json',
      headers: { 'content-type': 'application/json', origin: `https://${host}`, referer: entryUrl },
      body: JSON.stringify({
        PageIndex: page - 1,
        PageSize: officialSyncPageSize,
        Category: categories,
        ...(direction && categoryIds?.length ? { [direction]: categoryIds.map(Number) } : {}),
        KeyWords: '',
        SpecialType: 0,
        PortalId: portal?.portalId ?? '',
        DisplayFields: [
          'Category',
          ...(direction ? [direction] : []),
          'Kind',
          'LocId',
          'PostDate',
          'Degree',
          ...(portal ? ['Org'] : []),
        ],
      }),
    }),
    parsePage(body) {
      const data = parsePublic(
        z.object({
          Code: z.literal(200),
          Count: z.number().int().nonnegative(),
          Data: z.array(z.unknown()),
        }),
        body,
      );
      // Count 供诊断和下架保护参考，翻页与覆盖以实收列表为准。
      return { records: data.Data, total: data.Count };
    },
    identifyRecord(value) {
      const identity = identitySchema.safeParse(value);
      if (!identity.success) return null;
      if (!categories.includes(identity.data.CategoryId))
        throw new SourceError('parse_changed', 'Beisen recruitment category differs.');
      return {
        externalJobId: identity.data.Id,
        sourceUrl: detailUrl(identity.data),
        ...(portal?.separateInterns ? { category: mixedCategory(value, portal) } : {}),
      };
    },
    parseRecord: (value) => parsePublic(jobSchema, value),
    fields(row) {
      if (!categories.includes(row.CategoryId))
        throw new SourceError('parse_changed', 'Beisen job category differs.');
      const duty = convert(row.Duty ?? '', { wordwrap: false }).trim();
      const requirement = convert(row.Require ?? '', { wordwrap: false }).trim();
      if (
        !duty &&
        !requirement &&
        (!portal || (row.Duty === undefined && row.Require === undefined))
      )
        throw new SourceError('parse_changed', 'Beisen official job body is missing.');
      const published = row.ChangeDate ? Date.parse(row.ChangeDate) : NaN;
      return {
        externalJobId: row.Id,
        title: row.JobAdName,
        ...(portal && isPlaceholderAtsBody(duty, requirement) ? { missingOfficialBody: true } : {}),
        description: [duty && `岗位职责\n${duty}`, requirement && `任职要求\n${requirement}`]
          .filter(Boolean)
          .join('\n\n'),
        recruitmentCategory: portal?.separateInterns
          ? mixedCategory(row, portal)
          : channel === 'intern'
            ? 'internship'
            : channel,
        locations: row.LocNames.map((name) => name.trim()).filter(Boolean),
        // 北森可能用空串表示未披露，领域可选文本使用 null。
        employmentType: row.Kind,
        educationText: row.Degree,
        detailUrl: detailUrl(row),
        department: row.Org,
        // 0001-01-01 是北森未设置时间时返回的哨兵值。
        publishedAtMs: Number.isFinite(published) && published >= 0 ? published : null,
        provenance: {
          description: '$.Duty + $.Require',
          recruitmentCategory: portal?.internRoleSuffix
            ? '$.Kind + $.CategoryId + $.JobAdName'
            : portal?.separateInterns
              ? '$.Kind + $.CategoryId'
              : '$.CategoryId',
          locations: '$.LocNames',
        },
      };
    },
  });
  // 按完整原始列表确认翻页和去重后再分流，避免中间一页没有目标职位就提前结束。
  const base = portal?.separateInterns
    ? createInlineChannelViewAdapter({ key: sourceKey, channel, base: () => list })
    : list;
  if (!direction) return base;
  return withBeisenDirection(base, direction);
}

/** 北森列表返回分类名，查询直接使用本门户静态表中的编号。 */
export function withBeisenDirection<Config>(
  base: JobSourceAdapter<Config, never>,
  field: 'ClassificationOne' | 'ClassificationTwo' | 'Classification4' = 'ClassificationOne',
): JobSourceAdapter<Config, never> {
  const summary = z.object({ [field]: optionalText });
  return {
    ...base,
    categoryId(raw) {
      return summary.safeParse(raw).data?.[field] ?? null;
    },
  };
}
