import { z } from 'zod';
import { mokaPageSize } from '../../catalog/official-page-size.js';
import { convert } from 'html-to-text';
import { SourceError, type SourcePageCollection } from '@jobhunter/recruitment/source-contracts';
import { parsePublic } from '../required-json/adapter.js';
import { otherSites, supportsCategorySite } from './categories.js';

// 文远官网使用原租户名；列表与详情都缺少用工字段时，明确的“实习生”职称才表示实习。
// 不以“实习经验”“实习生招聘专员”或泛项目名称分流。两个公开入口均有实习岗位。
const weride = {
  orgId: 'jingchi',
  companySlug: 'weride',
  name: '文远知行',
  listedInternRole: /实习生(?=$|[（(\s\-—/])/u,
} as const;
const werideCampus = {
  ...weride,
  siteId: '2137',
  site: 'campus',
  route: 'campus_apply',
} as const;
const werideSocial = { ...weride, siteId: '2138', site: 'social', route: 'apply' } as const;

// 经纬恒润的招聘总站、海外站和机器人专项均含主站之外的独有职位。
const hirain = { orgId: 'jingweihengrun', companySlug: 'hirain', name: '经纬恒润' } as const;
const hirainCampus = { ...hirain, site: 'campus', route: 'campus-recruitment' } as const;
const hirainSocial = {
  ...hirain,
  site: 'social',
  route: 'social-recruitment',
  channel: 'social',
} as const;

// 速腾聚创的天才罗伯特项目发布实习与正式岗位，招聘性质逐条取自官网。
const robosense = { orgId: 'robosense', name: '速腾聚创' } as const;
const robosenseIntern = {
  ...robosense,
  siteId: '118867',
  site: 'social',
  route: 'social-recruitment',
} as const;
const robosenseSocial = {
  ...robosenseIntern,
  siteId: '77883',
  // 社招站未提供用工性质，正式标注实习的岗位才进入实习渠道。
  listedInternRole: /实习生\d*(?=$|[（(\s\-—/])|[（(]实习[）)]$/u,
} as const;
const talent = {
  ...robosense,
  siteId: '141961',
  site: 'campus',
  route: 'campus-recruitment',
} as const;

/** 已核实的官方入口及分类边界；同一门户的实习项目与校招通过字段分流。 */
export const mokaSites = {
  'weride.intern': { ...werideCampus, channel: 'intern' },
  'weride.intern.social': { ...werideSocial, channel: 'intern' },
  'weride.campus': { ...werideCampus, channel: 'campus' },
  'weride.social': { ...werideSocial, channel: 'social' },
  'robosense.intern.talent': { ...talent, channel: 'intern' },
  'robosense.intern': { ...robosenseIntern, channel: 'intern' },
  'robosense.intern.social': { ...robosenseSocial, channel: 'intern' },
  'robosense.social': { ...robosenseSocial, channel: 'social' },
  'robosense.social.intern': { ...robosenseIntern, channel: 'social' },
  'robosense.campus.talent': { ...talent, channel: 'campus' },
  'robosense.campus': { ...talent, siteId: '69887', channel: 'campus' },
  'huahong.campus': {
    orgId: 'huahong',
    siteId: '78009',
    site: 'campus',
    channel: 'campus',
    name: '华虹集团',
    route: 'campus-recruitment',
  },
  'amec.intern': {
    orgId: 'amec',
    siteId: '146254',
    site: 'campus',
    channel: 'intern',
    name: '中微公司',
    route: 'campus-recruitment',
  },
  'amec.campus': {
    orgId: 'amec',
    siteId: '4362',
    site: 'campus',
    channel: 'campus',
    name: '中微公司',
    route: 'campus_apply',
  },
  'amec.social': {
    orgId: 'amec',
    siteId: '28371',
    site: 'social',
    channel: 'social',
    name: '中微公司',
    route: 'apply',
  },
  'hygon.campus': {
    orgId: 'hygon',
    siteId: '169939',
    site: 'campus',
    channel: 'campus',
    name: '海光信息',
    route: 'campus-recruitment',
  },
  'hygon.social': {
    orgId: 'hygon',
    siteId: '169938',
    site: 'social',
    channel: 'social',
    name: '海光信息',
    route: 'social-recruitment',
  },
  'cambricon.intern': {
    orgId: 'cambricon',
    siteId: '44201',
    site: 'campus',
    channel: 'intern',
    name: '寒武纪',
    route: 'campus-recruitment',
  },
  'cambricon.campus': {
    orgId: 'cambricon',
    siteId: '44201',
    site: 'campus',
    channel: 'campus',
    name: '寒武纪',
    route: 'campus-recruitment',
  },
  'cambricon.social': {
    orgId: 'cambricon',
    siteId: '1113',
    site: 'social',
    channel: 'social',
    name: '寒武纪',
    route: 'apply',
  },
  'hirain.intern': { ...hirainCampus, siteId: '168293', channel: 'intern' },
  'hirain.campus': { ...hirainCampus, siteId: '168294', channel: 'campus' },
  'hirain.campus.robot': { ...hirainCampus, siteId: '170270', channel: 'campus' },
  'hirain.social': { ...hirainSocial, siteId: '171979' },
  'hirain.social.main': { ...hirainSocial, siteId: '168299' },
  'hirain.social.overseas': { ...hirainSocial, siteId: '170245' },
} as const;
/** 物理来源只允许核实过的固定站点。 */
export type MokaKey = keyof typeof mokaSites;
/** 仅向已核实支持职能参数的站点发送筛选条件。 */
export function supportsMokaCategory(key: MokaKey): boolean {
  return supportsCategorySite(mokaSites[key].siteId);
}
/** 官方入口同时用于匿名导航和稳定详情链接，不保存会话参数。 */
export function mokaEntry(key: MokaKey): string {
  const s = mokaSites[key];
  return `https://app.mokahr.com/${s.route}/${s.orgId}/${s.siteId}#/jobs`;
}
/** 公开字段白名单；内部审批、候选人、联系人及会话字段均不进入采集契约。 */
const publicJobSchema = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1),
  status: z.enum(['open', 'pause', 'closed']),
  category: z.enum(['internship', 'campus', 'social']),
  description: z.string(),
  officialBodyChecked: z.boolean().default(false),
  locations: z.array(z.string()),
  department: z.string().nullable(),
  education: z.string().nullable(),
  taxonomy: z.string().nullable(),
  categoryId: z
    .string()
    .regex(/^(?:0|[1-9]\d*)$/)
    .optional(),
});
/** 中立浏览器仅返回这些可持久化的公开职位字段。 */
export type MokaPublicJob = z.infer<typeof publicJobSchema>;
const rawJobSchema = z.object({
  id: z.uuid(),
  orgId: z.string(),
  title: z.string().trim().min(1),
  status: z.enum(['open', 'pause', 'closed']),
  hireMode: z.union([z.literal(1), z.literal(2)]),
  commitment: z.string().nullish(),
  jobDescription: z.string().nullish(),
  projectFolder: z.object({ name: z.string() }).nullish(),
  department: z.object({ name: z.string() }).nullish(),
  education: z.string().nullish(),
  zhineng: z.object({ name: z.string(), id: z.int().positive().nullish().catch(null) }).nullish(),
  locations: z
    .array(
      z.object({
        cityName: z.string().optional(),
        provinceName: z.string().optional(),
        country: z.string().optional(),
      }),
    )
    .default([]),
});

/** 优先按官方用工字段和项目分流，仅允许核实过的门户补充正式标注的实习生职称。 */
export function parseMokaJob(value: unknown, key: MokaKey, full = false): MokaPublicJob {
  const parsed = rawJobSchema.safeParse(value);
  if (!parsed.success) {
    // 仅输出已定义字段路径与错误代码，帮助定位协议变化；不回显官网正文或内部值。
    const issues = parsed.error.issues
      .slice(0, 3)
      .map((issue) => `${issue.path.join('.')}:${issue.code}`)
      .join(', ');
    throw new SourceError('parse_changed', `Moka public job fields changed (${issues}).`);
  }
  const job = parsed.data;
  const site = mokaSites[key];
  if (job.orgId !== site.orgId) throw new SourceError('parse_changed', 'Moka job company differs.');
  const internship =
    /实习|intern/i.test(job.commitment ?? '') ||
    /实习|intern/i.test(job.projectFolder?.name ?? '') ||
    (!job.commitment &&
      !job.projectFolder?.name &&
      'listedInternRole' in site &&
      site.listedInternRole.test(job.title));
  const description = convert(job.jobDescription ?? '', { wordwrap: false }).trim();
  // 字段整体缺失时无法判断职能。只有明确标为“其它”且没有编号的行可复用官网 0。
  const other =
    otherSites.has(site.siteId) && job.zhineng?.name === '其它' && job.zhineng.id === undefined;
  const categoryId = other ? '0' : job.zhineng?.id?.toString();
  return {
    id: job.id,
    title: job.title,
    status: job.status,
    category: internship ? 'internship' : job.hireMode === 2 ? 'campus' : 'social',
    description,
    officialBodyChecked: full || Boolean(description),
    locations: job.locations
      .map((l) => {
        // 官网页面常把区县放在 cityName；保留省级字段，避免国内岗位被误过滤为未知地区。
        const parts = [
          ...new Set(
            [l.provinceName, l.cityName].filter(
              (v): v is string => typeof v === 'string' && Boolean(v.trim()),
            ),
          ),
        ];
        return parts.length ? parts.join('·') : (l.country ?? '');
      })
      .filter(Boolean),
    // 集团项目可能代表成员公司，保留原官方项目名称，不冒充统一招聘主体。
    department: job.department?.name ?? job.projectFolder?.name ?? null,
    education: job.education ?? null,
    taxonomy: job.zhineng?.name ?? null,
    ...(!full && supportsMokaCategory(key) && categoryId ? { categoryId } : {}),
  };
}
/** 已清洗记录仍需校验身份和正文，防止浏览器或测试传入未经确认的占位数据。 */
export function parseMokaPublicJob(value: unknown): MokaPublicJob {
  return parsePublic(publicJobSchema, value);
}
/** 所有列表先确认站点归属和官方总数，再逐个剥离非公开字段。 */
export function parseMokaPage(
  value: unknown,
  key: MokaKey,
): { total: number; records: MokaPublicJob[] } {
  const data = parsePublic(
    z.object({
      jobStats: z.object({ orgId: z.string(), total: z.number().int().nonnegative() }),
      jobs: z.array(z.unknown()),
    }),
    value,
  );
  if (data.jobStats.orgId !== mokaSites[key].orgId)
    throw new SourceError('parse_changed', 'Moka list company differs.');
  return { total: data.jobStats.total, records: data.jobs.map((job) => parseMokaJob(job, key)) };
}
/** 采集器报告终页；适配器复核实际页序、总数、身份和唯一数，异常不能推导下架。 */
export function validateMokaCollection(
  value: SourcePageCollection,
): Required<SourcePageCollection> {
  const total = value.pages[0]?.total;
  if (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0)
    throw new SourceError('parse_changed', 'Moka collection has no verified total.');
  const ids = new Set<string>();
  let duplicates = 0;
  let changed = false;
  let invalid = false;
  for (const [index, page] of value.pages.entries()) {
    changed ||= page.total !== total;
    invalid ||= page.page !== index + 1 || page.records.length > mokaPageSize;
    for (const raw of page.records) {
      const job = parseMokaPublicJob(raw);
      if (ids.has(job.id)) duplicates++;
      ids.add(job.id);
    }
  }
  const reason = invalid ? 'invalid_page_boundary' : (value.diagnostics?.reason ?? null);
  return {
    ...value,
    coverage: invalid ? 'partial' : value.coverage,
    diagnostics: {
      ...value.diagnostics,
      reason,
      retryable: false,
      expectedCount: total,
      discoveredCount: ids.size,
      duplicateIds: duplicates,
      totalChanged: changed,
      absenceReliable:
        value.coverage === 'complete' && !reason && !duplicates && !changed && ids.size === total,
    },
  };
}
