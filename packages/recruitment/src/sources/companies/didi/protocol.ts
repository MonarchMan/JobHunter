import { SourceError, type SourcePageCollection } from '@jobhunter/recruitment/source-contracts';
import { z } from 'zod';
import { mokaPageSize, officialSyncPageSize } from '../../catalog/official-page-size.js';

/** 国内三渠道、四个物理来源采用官方导航指向的独立站点，不混入海外站。 */
export const didiSites = {
  'didi.social': {
    channel: 'social',
    host: 'talent.didiglobal.com',
    entry: 'https://talent.didiglobal.com/social/list/1',
    detail: 'https://talent.didiglobal.com/social/p/',
    pageSize: officialSyncPageSize,
    siteId: null,
  },
  'didi.intern': {
    channel: 'intern',
    host: 'app.mokahr.com',
    entry: 'https://app.mokahr.com/apply/didiglobal/6222#/jobs',
    detail: 'https://app.mokahr.com/apply/didiglobal/6222#/job/',
    pageSize: mokaPageSize,
    siteId: '6222',
  },
  'didi.campus': {
    channel: 'campus',
    host: 'campus.didiglobal.com',
    entry: 'https://campus.didiglobal.com/campus_apply/didiglobal/96064#/jobs',
    detail: 'https://campus.didiglobal.com/campus_apply/didiglobal/96064#/job/',
    pageSize: mokaPageSize,
    siteId: '96064',
  },
  'didi.campus.elite': {
    channel: 'campus',
    host: 'app.mokahr.com',
    entry: 'https://app.mokahr.com/campus-recruitment/didiglobal/116021#/jobs',
    detail: 'https://app.mokahr.com/campus-recruitment/didiglobal/116021#/job/',
    pageSize: mokaPageSize,
    siteId: '116021',
  },
} as const;
/** 物理来源键。 */
export type DidiKey = keyof typeof didiSites;
/** 明确采样上限，不将部分列表冒充完整同步。容量只能是对应官网已验证值。 */
export function didiConfigSchema(key: DidiKey): z.ZodType<DidiConfig> {
  return z
    .object({
      pageSize: z.literal(didiSites[key].pageSize).default(didiSites[key].pageSize),
      maximumPages: z.number().int().min(1).max(1000).default(1000),
      pageSampling: z.enum(['sequential', 'first-last']).default('sequential'),
    })
    .strict();
}
/** 生产配置。 */
export interface DidiConfig {
  readonly pageSize: number;
  readonly maximumPages: number;
  readonly pageSampling: 'sequential' | 'first-last';
}
/** 已白名单归一后的中间职位；正文缺失只能延迟取详情，不能持久化占位正文。 */
const jobSchema = z.object({
  id: z.string().min(1),
  channel: z.enum(['social', 'intern', 'campus']),
  status: z.enum(['open', 'pause', 'closed']),
  title: z.string().trim().min(1),
  description: z.string().trim().min(1).nullable(),
  locations: z.array(z.string().trim().min(1)),
  department: z.string().nullable(),
  education: z.string().nullable(),
  taxonomy: z.string().nullable(),
  publishedAt: z.number().int().nonnegative().nullable(),
  updatedAt: z.string().optional(),
  jdNo: z.string().nullable(),
  direction: z.string().regex(/^\d+$/).optional(),
  excludedRecruitmentType: z.boolean().default(false),
});
/** 白名单公开职位，不包含招聘内部配置或会话字段。 */
export type DidiJob = z.infer<typeof jobSchema>;
const idSchema = z
  .union([z.number().int().positive().max(Number.MAX_SAFE_INTEGER), z.string().regex(/^[1-9]\d*$/)])
  .transform(String);
const socialListSchema = z.object({
  jdId: idSchema,
  jobType: idSchema.nullish().catch(null),
  jdNo: z.string().min(1),
  jobName: z.string().trim().min(1),
  workArea: z.string().trim().min(1),
  deptName: z.string().nullable().optional(),
});
const socialDetailSchema = z.object({
  jdNo: z.string().min(1),
  jobName: z.string().trim().min(1),
  // 详情由稳定 jdNo 与已验证列表身份绑定；官网新详情不再回显 recruitType。
  jdStatus: z.union([z.literal(2), z.literal(3)]),
  jobDesc: z.string().trim().min(1),
  qualification: z.string().trim().min(1),
  workArea: z.string().trim().min(1),
  deptName: z.string().nullable().optional(),
  jobType: z.string().nullable().optional(),
});
const mokaJobSchema = z.object({
  id: z.uuid(),
  orgId: z.literal('didiglobal'),
  status: z.enum(['open', 'pause', 'closed']),
  hireMode: z.number().int(),
  commitment: z.string(),
  title: z.string().trim().min(1),
  jobDescription: z.string().nullable().optional(),
  locations: z.array(
    z.object({
      cityName: z.string().optional(),
      provinceName: z.string().optional(),
      country: z.string().optional(),
    }),
  ),
  department: z.object({ name: z.string() }).nullable().optional(),
  education: z.string().nullable().optional(),
  zhineng: z.object({ name: z.string() }).nullable().optional(),
  publishedAt: z.string().optional(),
  updatedAt: z.unknown().optional(),
});

/** 安全提取正文展示文本，实体只用于纯文本，不重新解释为 HTML。 */
export function didiText(value: string): string {
  return value
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(?:br\s*\/?|\/p|\/div|\/li)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(
      /&(amp|lt|gt|quot|apos|nbsp);/g,
      (_m, key: string) =>
        ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' })[key] ?? '',
    )
    .replace(/&#(x[\da-f]+|\d+);/gi, (_m, n: string) => {
      const v = n[0]?.toLowerCase() === 'x' ? Number.parseInt(n.slice(1), 16) : Number(n);
      return v > 0 && v <= 0x10ffff && !(v >= 0xd800 && v <= 0xdfff) ? String.fromCodePoint(v) : '';
    })
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
/** Moka 不带时区的官网时间按中国标准时间解释，拒绝日期溢出。 */
function timestamp(value: string | undefined): number | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value))
    throw new SourceError('parse_changed', 'Didi publication time changed.');
  const full = value.length === 16 ? `${value}:00` : value;
  const ms = Date.parse(`${full}+08:00`);
  if (!Number.isFinite(ms) || new Date(ms + 8 * 3600000).toISOString().slice(0, 19) !== full)
    throw new SourceError('parse_changed', 'Didi publication time is invalid.');
  return ms;
}
/** 公司协议错误不输出原始业务消息。 */
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  // 1、仅暴露 Schema 定义的字段路径与错误代码，不包含上游值或内部业务消息。
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 3)
      .map((issue) => `${issue.path.join('.') || '$'}:${issue.code}`)
      .join(', ');
    throw new SourceError('parse_changed', `Didi public job schema changed (${issues}).`);
  }
  return parsed.data;
}
/** 社招成功 envelope；访问失败和登录失败不能被解释为零岗位。 */
function socialData(value: unknown): unknown {
  const envelope = parse(
    z.object({ meta: z.object({ code: z.number() }), data: z.unknown().optional() }),
    value,
  );
  if ([10039, 10100].includes(envelope.meta.code))
    throw new SourceError('access_blocked', 'Didi anonymous request is unavailable.');
  if (envelope.meta.code !== 0)
    throw new SourceError('parse_changed', 'Didi business response changed.');
  return envelope.data;
}
/** 校验已清洗记录身份，阻止跨渠道或跨协议 ID 污染。 */
export function parseDidiJob(value: unknown, key: DidiKey): DidiJob {
  const job = parse(jobSchema, value);
  if (
    job.channel !== didiSites[key].channel ||
    !(key === 'didi.social'
      ? /^[1-9]\d*$/.test(job.id) && job.jdNo
      : z.uuid().safeParse(job.id).success)
  )
    throw new SourceError('parse_changed', 'Didi job identity changed.');
  return job;
}
/** Moka 原始客户端已完成业务解封；此处仍校验公开结构与站点所属公司/招聘性质。 */
export function parseDidiMokaJob(value: unknown, key: DidiKey, detail = false): DidiJob {
  const job = parse(mokaJobSchema, value);
  // 1、仅实习站已确认的全职组合可排除，原始记录仍参与分页完整性校验。
  const excludedRecruitmentType =
    key === 'didi.intern' && job.hireMode === 1 && job.commitment === '全职';
  if (
    key === 'didi.social' ||
    job.hireMode !== (key === 'didi.intern' ? 1 : 2) ||
    (!excludedRecruitmentType && job.commitment !== (key === 'didi.intern' ? '实习' : '全职'))
  )
    throw new SourceError('parse_changed', 'Didi Moka recruitment type changed.');
  const description = job.jobDescription ? didiText(job.jobDescription) : null;
  // 官网修改时间只作缓存证据。格式缺失或日期非法时沿用短缓存。
  const updatedAt = z.iso.datetime({ local: true }).safeParse(job.updatedAt);
  if ((detail || didiSites[key].channel === 'campus') && !description)
    throw new SourceError('parse_changed', 'Didi job description is missing.');
  return parseDidiJob(
    {
      id: job.id,
      channel: didiSites[key].channel,
      status: job.status,
      title: job.title,
      description,
      locations: job.locations
        .map((l) => [l.cityName, l.provinceName, l.country].find((v) => v?.trim()) ?? '')
        .filter(Boolean),
      department: job.department?.name ?? null,
      education: job.education ?? null,
      taxonomy: job.zhineng?.name ?? null,
      publishedAt: timestamp(job.publishedAt),
      ...(key === 'didi.intern' && !detail && updatedAt.success
        ? { updatedAt: updatedAt.data }
        : {}),
      jdNo: null,
      excludedRecruitmentType,
    },
    key,
  );
}
/** 列表解析只保存必要公开字段，社招的刷新时间不冒充发布日期。 */
export function parseDidiPage(
  value: unknown,
  key: DidiKey,
  expectedPage = 1,
): { total: number; records: DidiJob[] } {
  if (key === 'didi.social') {
    const data = parse(
      z.object({
        total: z.number().int().nonnegative(),
        items: z.array(socialListSchema),
        page: z.number().int().positive(),
        size: z.literal(officialSyncPageSize),
      }),
      socialData(value),
    );
    // 1、校验上游实际回显；页码不能由请求自填后冒充已验证响应。
    if (data.page !== expectedPage)
      throw new SourceError('parse_changed', 'Didi response page differs from the requested page.');
    // 2、业务与分页身份一致后，才清洗并输出该页公开岗位。
    return {
      total: data.total,
      records: data.items.map((j) =>
        parseDidiJob(
          {
            id: j.jdId,
            channel: 'social',
            status: 'open',
            jdNo: j.jdNo,
            ...(j.jobType ? { direction: j.jobType } : {}),
            title: j.jobName,
            description: null,
            locations: j.workArea
              .split(/[,，、]/)
              .map((s) => s.trim())
              .filter(Boolean),
            department: j.deptName ?? null,
            education: null,
            taxonomy: null,
            publishedAt: null,
          },
          key,
        ),
      ),
    };
  }
  const data = parse(
    z.object({
      jobStats: z.object({ orgId: z.literal('didiglobal'), total: z.number().int().nonnegative() }),
      jobs: z.array(z.unknown()),
    }),
    value,
  );
  return { total: data.jobStats.total, records: data.jobs.map((j) => parseDidiMokaJob(j, key)) };
}
/** 详情必须与已发现 ID/招聘编号绑定，不能将相似职位响应作为目标正文。 */
export function parseDidiDetail(value: unknown, key: DidiKey, listed: DidiJob): DidiJob {
  if (key === 'didi.social') {
    const job = parse(socialDetailSchema, socialData(value));
    if (job.jdNo !== listed.jdNo)
      throw new SourceError('parse_changed', 'Didi detail job number differs.');
    // 官网开放态包括 2 和 3；关闭态没有正文，详情阶段按 not_found 隔离。
    if (job.jdStatus === 3) throw new SourceError('not_found', 'Didi job is not open.');
    return parseDidiJob(
      {
        ...listed,
        title: job.jobName,
        description: `工作职责\n${didiText(job.jobDesc)}\n\n任职要求\n${didiText(job.qualification)}`,
        locations: job.workArea
          .split(/[,，、]/)
          .map((s) => s.trim())
          .filter(Boolean),
        department: job.deptName ?? null,
        taxonomy: job.jobType ?? null,
      },
      key,
    );
  }
  const job = parseDidiMokaJob(value, key, true);
  if (job.id !== listed.id) throw new SourceError('parse_changed', 'Didi detail identity differs.');
  return job;
}
/** 校验完整分页闭合，异常优先于采样原因；partial 不会升级为 complete。 */
export function validateDidiCollection(
  value: SourcePageCollection,
  key: DidiKey,
  size: number,
): SourcePageCollection {
  const total = value.pages[0]?.total;
  if (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0)
    throw new SourceError('parse_changed', 'Didi collection lacks a verified total.');
  const expectedPages = Math.max(1, Math.ceil(total / size));
  const ids = new Set<string>();
  const numbers = new Set<number>();
  let duplicateIds = 0;
  let totalChanged = false;
  let invalid = false;
  const pages = [];
  // 1、逐页校验边界、总数、身份与唯一 ID。
  for (const page of value.pages) {
    totalChanged ||= page.total !== total;
    invalid ||=
      !Number.isSafeInteger(page.page) ||
      page.page < 1 ||
      numbers.has(page.page) ||
      (value.coverage === 'complete' && page.page !== pages.length + 1) ||
      page.records.length > size;
    numbers.add(page.page);
    const records = page.records.map((v) => {
      const job = parseDidiJob(v, key);
      if (ids.has(job.id)) duplicateIds += 1;
      ids.add(job.id);
      return job;
    });
    pages.push({ ...page, records });
  }
  // 2、由采集器确认终页；这里只核验实际边界和身份。
  const reason = invalid
    ? 'invalid_page_boundary'
    : (value.diagnostics?.reason ??
      (value.coverage === 'complete' ? null : 'incomplete_collection'));
  return {
    ...value,
    pages,
    coverage: invalid ? 'partial' : value.coverage,
    diagnostics: {
      reason,
      retryable: value.diagnostics?.retryable ?? false,
      absenceReliable:
        value.diagnostics?.absenceReliable !== false &&
        reason === null &&
        duplicateIds === 0 &&
        !totalChanged &&
        ids.size === total,
      expectedCount: total,
      discoveredCount: ids.size,
      expectedPages,
      fetchedPages: pages.length,
      duplicateIds,
      totalChanged,
    },
  };
}
/** 生产默认顺序采集，显式 smoke 最多三页且包含首尾。 */
export function didiPageNumbers(
  total: number,
  size: number,
  maximum: number,
  sampling: 'sequential' | 'first-last',
): number[] {
  const count = Math.max(1, Math.ceil(total / size));
  return sampling === 'first-last' && count > maximum && maximum >= 2
    ? [...new Set([1, ...(maximum >= 3 ? [Math.ceil(count / 2)] : []), count])]
    : Array.from({ length: Math.min(count, maximum) }, (_, i) => i + 1);
}
