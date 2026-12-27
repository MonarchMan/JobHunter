import { z } from 'zod';
import { mokaPageSize } from '../../catalog/official-page-size.js';
import { convert } from 'html-to-text';
import { SourceError, type SourcePageCollection } from '@jobhunter/recruitment/source-contracts';
import { parsePublic } from '../required-json/adapter.js';
import { parsePublicationTime } from '../normalization/publication-time.js';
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

// 中兴应届与实习共用校园门户，职位性质优先于网站类别。
const zteCampus = {
  orgId: 'zte',
  name: '中兴通讯',
  siteId: '46903',
  site: 'campus',
  route: 'campus-recruitment',
  projects: new Map([
    ['100022014', 'campus'],
    ['100076448', 'internship'],
  ] as const),
} as const;
const fiberhome = { orgId: 'whfhtx', companySlug: 'fiberhome', name: '烽火通信' } as const;
const ruijie = { orgId: 'ruijie', name: '锐捷网络' } as const;
const jsfund = { orgId: 'jsfund', name: '嘉实基金' } as const;
const quectel = { orgId: 'quectel', name: '移远通信', siteId: '65934' } as const;
const gigadevice = { orgId: 'gigadevice', name: '兆易创新' } as const;
const gigadeviceSocial = {
  ...gigadevice,
  siteId: '100227',
  // 本站「全职」字段也覆盖整周出勤的实习生，只采信明确的岗位名称。
  explicitInternRole: /实习生(?:（[^）]*）)?$/u,
} as const;
const metax = {
  orgId: 'metax-tech',
  companySlug: 'metax',
  name: '沐曦股份',
  host: 'recruitment.metax-tech.com',
} as const;
const futu = { orgId: 'futu5', companySlug: 'futu', name: '富途' } as const;
const ubiquant = {
  orgId: 'ubiquantrecruit',
  companySlug: 'ubiquant',
  name: '九坤投资',
  // 职能只有详情才公开；部分“开发类”也正式标注为实习生，不能只读职能或列表。
  detailInternCategory: '实习招聘',
} as const;
const thfund = {
  orgId: 'thfund',
  name: '天弘基金',
  // 两个门户的详情均不标用工性质，只有明确的实习职称或实习项目才可分流。
  listedInternRole: /实习生(?=$|[（(\s\-—/])|[（(]日常实习可转暑期[-—）)]/u,
} as const;
const webank = {
  orgId: 'webankhr',
  companySlug: 'webank',
  name: '微众银行',
  host: 'campus.webank.com',
} as const;
const campus = { site: 'campus', route: 'campus-recruitment', channel: 'campus' } as const;
const social = { site: 'social', route: 'social-recruitment', channel: 'social' } as const;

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
  'metax.campus': { ...metax, ...campus, siteId: '58131', listedInternRole: /实习生$/u },
  'metax.intern': {
    ...metax,
    ...campus,
    siteId: '58131',
    channel: 'intern',
    listedInternRole: /实习生$/u,
  },
  'metax.social': { ...metax, ...social, siteId: '58147' },
  'futu.campus': { ...futu, ...campus, siteId: '141186' },
  'futu.intern': { ...futu, ...campus, siteId: '141186', channel: 'intern' },
  'futu.social': { ...futu, ...social, siteId: '141927' },
  'futu.intern.social': { ...futu, ...social, siteId: '141927', channel: 'intern' },
  'ubiquant.campus': { ...ubiquant, ...campus, siteId: '37031' },
  'ubiquant.intern': { ...ubiquant, ...campus, siteId: '37031', channel: 'intern' },
  'webank.campus': { ...webank, ...campus, siteId: '20060' },
  'webank.intern': { ...webank, ...campus, siteId: '16056', channel: 'intern' },
  'ruijie.campus': { ...ruijie, ...campus, siteId: '136206' },
  'ruijie.campus.star': { ...ruijie, ...campus, siteId: '188133' },
  'ruijie.social': { ...ruijie, ...social, siteId: '26518', route: 'apply' },
  'jsfund.campus': { ...jsfund, ...campus, siteId: '43906' },
  'jsfund.intern': { ...jsfund, ...campus, siteId: '44330', channel: 'intern' },
  'jsfund.social': { ...jsfund, ...social, siteId: '44123' },
  'jsfund.intern.social': { ...jsfund, ...social, siteId: '44123', channel: 'intern' },
  'quectel.campus': { ...quectel, ...campus },
  'quectel.intern': { ...quectel, ...campus, channel: 'intern' },
  'gigadevice.campus': { ...gigadevice, ...campus, siteId: '92215' },
  'gigadevice.intern': { ...gigadeviceSocial, ...social, channel: 'intern' },
  'gigadevice.social': { ...gigadeviceSocial, ...social },
  'thfund.campus': { ...thfund, ...campus, siteId: '46219' },
  'thfund.intern': { ...thfund, ...campus, siteId: '46219', channel: 'intern' },
  'thfund.social': { ...thfund, ...social, siteId: '46218' },
  'thfund.intern.social': { ...thfund, ...social, siteId: '46218', channel: 'intern' },
  'zte.intern': { ...zteCampus, channel: 'intern' },
  'zte.campus': { ...zteCampus, channel: 'campus' },
  'zte.social': {
    orgId: 'zte',
    name: '中兴通讯',
    siteId: '47588',
    site: 'social',
    route: 'social-recruitment',
    channel: 'social',
  },
  'fiberhome.campus': {
    ...fiberhome,
    siteId: '73922',
    site: 'campus',
    route: 'campus-recruitment',
    channel: 'campus',
  },
  'fiberhome.social': {
    ...fiberhome,
    siteId: '73921',
    site: 'social',
    route: 'social-recruitment',
    channel: 'social',
  },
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
  const host = 'host' in s ? s.host : 'app.mokahr.com';
  return `https://${host}/${s.route}/${s.orgId}/${s.siteId}#/jobs`;
}
/** 公开字段白名单；内部审批、候选人、联系人及会话字段均不进入采集契约。 */
const publicJobSchema = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1),
  status: z.enum(['open', 'pause', 'closed']),
  category: z.enum(['internship', 'campus', 'social', 'program']),
  publishedAtMs: z.int().nonnegative().optional(),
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
  publishedAt: z.unknown().optional(),
  jobDescription: z.string().nullish(),
  projectFolder: z.object({ name: z.string(), id: z.unknown().optional() }).nullish(),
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
  // 项目式门户的校园列表同时含实习与应届生。新项目未确认性质前不允许推断下架。
  if ('projects' in site) {
    const projects: ReadonlyMap<string, string> = site.projects;
    const id = job.projectFolder?.id;
    const category = projects.get(
      typeof id === 'number' || typeof id === 'string' ? String(id) : '',
    );
    if (
      !category ||
      job.hireMode !== 2 ||
      (category === 'internship') !== /实习|intern/i.test(job.projectFolder?.name ?? '')
    )
      throw new SourceError('parse_changed', 'Moka recruitment project differs.');
  }
  const internship =
    // 嘉实官网的实习专站也会使用“全职”描述出勤要求，招聘入口决定渠道。
    key === 'jsfund.intern' ||
    ('explicitInternRole' in site && site.explicitInternRole.test(job.title)) ||
    /实习|intern/i.test(job.commitment ?? '') ||
    /实习|intern/i.test(job.projectFolder?.name ?? '') ||
    ('detailInternCategory' in site &&
      !job.commitment &&
      (job.zhineng?.name === site.detailInternCategory ||
        (!job.projectFolder?.name && /实习生(?=$|[（(\s\-—/])/u.test(job.title)))) ||
    (!job.commitment &&
      !job.projectFolder?.name &&
      'listedInternRole' in site &&
      site.listedInternRole.test(job.title));
  const description = convert(job.jobDescription ?? '', { wordwrap: false }).trim();
  // 在校生交流和联赛报名共用职位详情模板，只纳入原始分页核对。
  const program =
    (key === 'ruijie.campus.star' &&
      job.title === '星辰-非应届在校生' &&
      description.includes('本职位不进入校园招聘流程')) ||
    (site.orgId === 'ubiquantrecruit' &&
      /量化联赛.*报名入口$/u.test(job.title) &&
      description.includes('赛事报名'));
  const category = internship ? 'internship' : job.hireMode === 2 ? 'campus' : 'social';
  // 字段整体缺失时无法判断职能。只有明确标为“其它”且没有编号的行可复用官网 0。
  const other =
    otherSites.has(site.siteId) && job.zhineng?.name === '其它' && job.zhineng.id === undefined;
  const categoryId = other ? '0' : job.zhineng?.id?.toString();
  // 企业可能只提供创建及更新时间，这两者不能证明招聘发布时间。
  const publishedAtMs = parsePublicationTime(job.publishedAt);
  return {
    id: job.id,
    title: job.title,
    status: job.status,
    category: program ? 'program' : category,
    ...(publishedAtMs === null ? {} : { publishedAtMs }),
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
