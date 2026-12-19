import type { NormalizedJob } from './normalized-job.js';
import {
  canonicalJobFamilies,
  composeJobDirections,
  type CanonicalJobFamily,
} from './directions.js';
import { internetTechnologyDirections } from './industries/internet-technology.js';
import { smartAutoDirections } from './industries/smart-auto.js';
import { smartManufacturingDirections } from './industries/smart-manufacturing.js';
import { semiconductorDirections } from './industries/semiconductor.js';
import { newEnergyDirections } from './industries/new-energy.js';
import {
  artificialIntelligenceDirections,
  trainingResearchQualifier,
} from './industries/artificial-intelligence.js';
import { embodiedIntelligenceDirections } from './industries/embodied-intelligence.js';
import { fintechDirections } from './industries/fintech.js';
import { telecomDirections } from './industries/telecom.js';
import { gamingDirections } from './industries/gaming.js';
import { bankingDirections } from './industries/banking.js';
import { quantSecuritiesDirections } from './industries/quant-securities.js';

export { canonicalJobFamilies, type CanonicalJobFamily };

/** 编译期行业声明独立于采集开关，保证历史职位、个人资料和评分使用相同语义。 */
export const jobDirections = composeJobDirections([
  internetTechnologyDirections,
  smartAutoDirections,
  smartManufacturingDirections,
  semiconductorDirections,
  newEnergyDirections,
  artificialIntelligenceDirections,
  embodiedIntelligenceDirections,
  fintechDirections,
  telecomDirections,
  gamingDirections,
  bankingDirections,
  quantSecuritiesDirections,
]);
export const canonicalJobSubfamilies = jobDirections.map((item) => item.name);
export type CanonicalJobSubfamily = (typeof canonicalJobSubfamilies)[number];

/** 一个岗位最多有一个方向，方向必须归属于所选大类。 */
export interface JobTaxonomy {
  readonly jobFamily: CanonicalJobFamily;
  readonly jobSubfamily: CanonicalJobSubfamily | null;
}

/** 明确职责覆盖标题里的业务对象，例如大模型产品经理、设备销售、研发质量工程师。 */
const responsibilities: readonly [CanonicalJobFamily, readonly string[]][] = [
  // 部门或业务对象可能出现在职责前后，如“供应链团队-算法工程师”。
  ['研发', ['算法工程师', '算法研究员', '算法实习生', '后端开发工程师', '前端开发工程师']],
  ['数据', ['数据分析师', '数据科学家', '数据开发工程师']],
  ['测试', ['测试开发工程师', '软件测试工程师', '硬件测试工程师']],
  ['质量', ['质量工程师', '品质工程师', 'sqe', 'pqe', 'qe']],
  ['工艺', ['工艺工程师', '制程工程师']],
  ['销售', ['销售', '商务拓展', '客户成功', '采销', '售前解决方案']],
  ['职能', ['人力资源', '招聘专员', '招聘经理', '财务', '法务', '行政', 'hr', 'hrbp']],
  ['职能', ['招聘负责人', '交付项目经理', '交付项目管理', '算法项目经理']],
  ['市场', ['市场营销', '市场推广', '公关', '品牌营销']],
  ['产品', ['产品经理', '产品策划']],
  ['运营', ['产品运营', '内容运营', '用户运营', '增长运营', '策略运营']],
  ['运营', ['运营经理', '运营总监', '基础设施运营']],
  ['供应链', ['采购', '供应链', '供应商管理']],
  ['质量', ['质量', '品质', '品控', '质检', 'qa', 'qc']],
  ['测试', ['测试']],
  ['设备', ['设备维护', '设备维修', '设备运维', '设备工程师', '设备保养']],
  ['工艺', ['工艺', '制程']],
  ['生产', ['生产管理', '生产计划', '生产调度', '生产主管']],
];

/** 泛职称和单独的“技术”不能证明是研发，仅在无细分方向时使用明确的大类证据。 */
const familyRules: readonly [CanonicalJobFamily, readonly string[]][] = [
  [
    '研发',
    [
      '研发',
      '软件开发',
      '硬件开发',
      '开发工程师',
      '架构师',
      '网络安全',
      '信息安全',
      '引擎开发',
      '软件工程师',
      '硬件工程师',
    ],
  ],
  ['数据', ['数据科学', '数据工程师', '数据开发', '数据治理']],
  ['产品', ['产品']],
  ['设计', ['设计', '交互', '用户体验']],
  ['运营', ['运营']],
  ['市场', ['市场', '品牌', '营销']],
  ['职能', ['职能', '人力', '招聘助理']],
  ['生产', ['生产工程师', '生产技术员', '生产岗', '生产类', '工业工程师']],
  ['设备', ['设备']],
  ['数据', ['数据']],
];

/** 专业词也可能指产品、服务对象或所属团队。明确的非研发岗位保留原职责判定。 */
const otherRole = [
  /运营总监|基础设施运营|招聘负责人|交付项目(?:经理|管理)|算法项目经理|售前解决方案/u,
  /产品(?:经理|策划|实习生|专家)|运营(?:专员|经理|实习生|专家)|管理经理|销售(?:经理|工程师|专家)|客户销售|采购|招聘(?:专员|经理)|财务bp|hrbp|市场营销|设计师/u,
  /数据(?:标注|分析师|科学家|开发)|质量(?:工程师|管理|控制)|测试(?:工程师|开发|实习生|负责人|软件开发)|开发(?:和|与)?测试|(?:工艺|设备)工程师/u,
  /用户研究|市场研究|行业研究|业务\s*bp/u,
];

/** 只提升可定位的专业职责，不把“开发工程师”“研发”或技术名词本身当成充分证据。 */
const technicalRoles = [
  /(?:前端|后端|服务端|客户端|全栈|软件|硬件|嵌入式|数据库|系统)(?:研发|开发|架构师)(?!质量|管理|销售|运营|测试)/u,
  /(?:^|[^a-z])(?:java|golang|python|c\+\+|ios|android)(?:\s*(?:研发|开发))?\s*(?:工程师|实习生|专家)/u,
  /(?:ai\s*应用|智能体|agent|大模型应用)\s*(?:开发|研发|架构工程师)(?!质量|管理|运营)/u,
  /(?:智能体|agent)\s*工程师/u,
  /(?:算法|算法研发|算法开发)(?:专家|实习|研究|开发|研发|工程师)/u,
  /(?:大模型|多模态|强化学习|机器学习|生成式推荐|预训练|训练数据|agentic|llm|推理框架).{0,30}(?:研究|模型训练|训练优化|框架工程师)/u,
  /(?:计算引擎|数据平台|数据处理|增量计算|知识库|data infra|查询|推理).{0,12}技术研究/u,
  /(?:技术研究员|合成数据研究员|数据库管控平台开发|研发实习生[（(][^）)]{1,12}系统|机器学习.{0,8}研发工程师)/u,
  /(?:大模型|多模态)(?:应用|安全训练|训练|算法)(?:[（(][^）)]{1,24}[）)])?(?:实习生|工程师|专家)/u,
  /(?:软件|系统|基础|技术|安全|资深)架构(?:师|工程师)/u,
];

/** 来源筛选证据与生成它的规则绑定，不持久化个人文本。 */
export const jobTaxonomyRules = {
  canonicalJobFamilies,
  jobDirections,
  trainingResearchQualifier: trainingResearchQualifier.source,
  responsibilities,
  familyRules,
  otherRole: otherRole.map((pattern) => pattern.source),
  technicalRoles: technicalRoles.map((pattern) => pattern.source),
};

/** 英文词按边界匹配，避免 build 命中 UI 或 mobile 命中 BI。 */
function matcher(term: string): (text: string) => boolean {
  const word = term.toLowerCase();
  if (!/[a-z]/u.test(word)) return (text) => text.includes(word);
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const pattern = new RegExp(
    (/^[a-z]/u.test(word) ? '(?<![a-z])' : '') +
      escaped +
      (/[a-z]$/u.test(word) ? '(?![a-z])' : ''),
    'u',
  );
  return (text) => pattern.test(text);
}

/** 预编译固定字典，避免逐职位构造正则。 */
function compile(
  rules: typeof familyRules,
): { family: CanonicalJobFamily; matches: ((text: string) => boolean)[] }[] {
  return rules.map(([family, terms]) => ({ family, matches: terms.map(matcher) }));
}
const duties = compile(responsibilities);
const fallback = compile(familyRules);
/** 精确选项由声明决定，不受新增标题规则的优先级影响。 */
const exactDirections = new Map(jobDirections.map((item) => [item.name.toLowerCase(), item]));
const terms = jobDirections
  .flatMap(({ family, name, aliases }) =>
    [name, ...(aliases ?? [])].map((term) => ({ family, name, term, matches: matcher(term) })),
  )
  .sort((a, b) => b.term.length - a.term.length);

/** 1、优先识别明确职责；2、同类取最具体的专业方向；3、证据不足才退回大类。 */
export function normalizeJobTaxonomy(value: string | null | undefined): JobTaxonomy {
  const text = value
    ?.trim()
    .toLowerCase()
    .replace(trainingResearchQualifier, '')
    .replace(/([\u4e00-\u9fff])\s+(?=[a-z])/gu, '$1');
  if (!text) return { jobFamily: '其他', jobSubfamily: null };
  // 资料和已归一化字段可直接传入一级名称，避免将其当作任意标题中的子串。
  const named = exactDirections.get(text);
  if (named) return { jobFamily: named.family, jobSubfamily: named.name };
  const exact = canonicalJobFamilies.find((family) => family === text);
  if (exact) return { jobFamily: exact, jobSubfamily: null };
  const duty =
    !otherRole.some((pattern) => pattern.test(text)) &&
    technicalRoles.some((pattern) => pattern.test(text))
      ? '研发'
      : duties.find((rule) => rule.matches.some((match) => match(text)))?.family;
  const direction = terms.find((item) => (!duty || duty === item.family) && item.matches(text));
  const jobFamily =
    duty ??
    direction?.family ??
    fallback.find((rule) => rule.matches.some((match) => match(text)))?.family ??
    '其他';
  return { jobFamily, jobSubfamily: direction?.name ?? null };
}

/** 标题优先，官网分类其次，部门兜底。跨大类的细分线索不能覆盖标题职责。 */
export function canonicalizeJobTaxonomy(
  job: Pick<NormalizedJob, 'title' | 'department' | 'jobFamily' | 'jobSubfamily'>,
): JobTaxonomy {
  const title = normalizeJobTaxonomy(job.title);
  const family = normalizeJobTaxonomy(job.jobFamily);
  const sub = normalizeJobTaxonomy(job.jobSubfamily);
  const department = normalizeJobTaxonomy(job.department);
  const evidence = [title, family, sub, department];
  const primary = evidence.find((item) => item.jobFamily !== '其他') ?? title;
  const direction = [title, sub, family, department].find(
    (item) => item.jobFamily === primary.jobFamily && item.jobSubfamily,
  );
  return direction ?? primary;
}
