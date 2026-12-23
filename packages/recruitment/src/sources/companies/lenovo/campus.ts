import { convert } from 'html-to-text';
import { z } from 'zod';
import { officialSyncPageSize } from '../../catalog/official-page-size.js';
import { SourceError, type SourceRequestContext } from '@jobhunter/recruitment/source-contracts';
import { isPlaceholderAtsBody } from '../../shared/normalization/ats-job-body.js';
import { normalizeJobTaxonomy } from '../../shared/normalization/job-taxonomy.js';
import {
  createRequiredJsonAdapter,
  parsePublic,
  type RequiredJsonConfig,
} from '../../shared/required-json/adapter.js';
import { campusEntry, type campusProjects } from './catalog.js';

/** 只接受校园站有独立分类和入口的三个招聘项目。 */
type Project = (typeof campusProjects)[number];
/** 一次官网同步中共享取消信号和限流客户端。 */
type Context = SourceRequestContext<RequiredJsonConfig>;
/** 按官网顺序解析逗号分隔的多选编码。 */
type Labels = (ids: string | null) => string[];
/** 每轮信号持有独立的城市与学历字典，下一轮重新核实。 */
interface Dictionaries {
  locations: Labels;
  education: Labels;
}

const host = 'talent.lenovo.com.cn';
const flag = z.union([z.literal(0), z.literal(1)]);
const identity = z.object({
  id: z.number().int().positive(),
  projectType: z.number().int(),
});
const pageSchema = z.object({
  total: z.number().int().nonnegative(),
  rows: z.array(identity),
});
const detailSchema = identity.extend({
  jobName: z.string().trim().min(1),
  jobDuties: z.string().nullable(),
  jobRequirement: z.string().nullable(),
  typeName: z.string().nullable(),
  workPlace: z.string().nullable(),
  educationRequired: z.string().nullable(),
  firstDeptId: z.string().nullable(),
  publishFlag: flag,
  activateFlag: flag,
});

/** 不使用个人登录态，门户只在 code 为 0 时返回有效项目数据。 */
async function read(context: Context, project: Project, path: string): Promise<unknown> {
  const url = `https://${host}/gateway/${path}`;
  const response = await context.http.request({
    url,
    allowedHosts: [host],
    sourceKey: project.key,
    requestId: context.requestId,
    timeoutMs: context.timeoutMs,
    signal: context.signal,
    responseType: 'json',
  });
  if (response.url !== url) throw new SourceError('parse_changed', '联想校园门户请求发生跳转。');
  return parsePublic(z.object({ code: z.literal(0), result: z.unknown() }), response.body).result;
}

/** 只校验所需的两个字典，其他个人简历选项不进入职位数据。 */
async function dictionaries(context: Context, project: Project): Promise<Dictionaries> {
  const groups = parsePublic(
    z.array(z.object({ dictCode: z.string(), children: z.unknown() })),
    await read(context, project, 'sysDict/all'),
  );
  const values = (code: string): Labels => {
    const rows = parsePublic(
      z.array(z.object({ dictName: z.string().trim().min(1), dictValue: z.number().int() })),
      groups.find((group) => group.dictCode === code)?.children,
    );
    const labels = new Map(rows.map((row) => [String(row.dictValue), row.dictName]));
    return (ids: string | null) =>
      ids
        ? ids.split(',').map((id) => {
            const label = labels.get(id.trim());
            if (!label) throw new SourceError('parse_changed', '联想职位出现未知字典值。');
            return label;
          })
        : [];
  };
  return { locations: values('city_portal'), education: values('education') };
}

/** 列表、详情共用职位查询接口，按项目标识验证返回值，避免串入另一分区。 */
export function createLenovoCampusAdapter(
  project: Project,
): ReturnType<typeof createRequiredJsonAdapter> {
  const detailUrl = (id: string): string => `https://${host}/position/detail?id=${id}`;
  const category = project.channel === 'intern' ? 'internship' : 'campus';
  const cache = new WeakMap<AbortSignal, Dictionaries>();
  return createRequiredJsonAdapter({
    company: { slug: 'lenovo', name: '联想' },
    key: project.key,
    channel: project.channel,
    entryUrl: campusEntry(project.type),
    hosts: [host],
    pageSize: officialSyncPageSize,
    allowEmptyList: true,
    detailUrl,
    async readPage(context, page, pageSize) {
      // 1、三类项目独立分页，禁止跨分区的摘要触发缺失推断。
      const query = new URLSearchParams({
        pageNum: String(page),
        pageSize: String(pageSize),
        projectType: String(project.type),
      });
      const result = await read(context, project, 'jobBase/list?' + query.toString());
      const { rows, total } = parsePublic(pageSchema, result);
      if (rows.some((row) => row.projectType !== project.type))
        throw new SourceError('parse_changed', '联想校园职位项目类型不匹配。');
      // 2、招聘季结束时官网会保留空项目，核对项目仍存在，避免把失效参数当成零岗位。
      if (page === 1 && !rows.length) {
        const statuses = parsePublic(
          z.array(z.object({ projectType: z.number().int(), activateFlag: flag })),
          await read(context, project, 'proj/status'),
        );
        if (statuses.filter((status) => status.projectType === project.type).length !== 1)
          throw new SourceError('parse_changed', '联想校园门户未确认该招聘项目。');
      }
      return { records: rows.map((row) => ({ id: String(row.id), category })), total };
    },
    async readDetail(context, id) {
      // 1、官网仍可查询下线职位，只有身份与项目均匹配才采信下线标志。
      const result = await read(context, project, `jobBase/list?jobId=${encodeURIComponent(id)}`);
      const { rows } = parsePublic(z.object({ rows: z.tuple([detailSchema]) }), result);
      const [row] = rows;
      if (String(row.id) !== id || row.projectType !== project.type)
        throw new SourceError('parse_changed', '联想校园详情身份或项目类型不匹配。');
      if (!row.publishFlag || !row.activateFlag)
        throw new SourceError('not_found', '联想校园职位已下线。', { closedJobId: id });
      // 2、仅在读到有效详情后请求字典，同一次同步复用，多城市按官网顺序保留。
      const labels = cache.get(context.signal) ?? (await dictionaries(context, project));
      cache.set(context.signal, labels);
      const description = [row.jobDuties, row.jobRequirement]
        .map((html) => convert(html ?? '', { wordwrap: false }).trim())
        .filter(Boolean)
        .join('\n\n');
      return {
        externalJobId: id,
        title: row.jobName,
        // firstDeptId 在公开详情中是部门名列表，若官网改回纯编码则不向用户展示。
        department: row.firstDeptId && /\p{L}/u.test(row.firstDeptId) ? row.firstDeptId : null,
        detailUrl: detailUrl(id),
        recruitmentCategory: category,
        // 例如供应链管理类下包含质量管理，官网大类不能覆盖明确的职位职责。
        taxonomyText:
          normalizeJobTaxonomy(row.jobName).jobFamily === '其他' ? row.typeName : row.jobName,
        locations: labels.locations(row.workPlace),
        educationText: labels.education(row.educationRequired).join('、') || null,
        description: description || '暂无',
        ...(isPlaceholderAtsBody(description) ? { missingOfficialBody: true } : {}),
        provenance: { description: 'jobDuties + jobRequirement', locations: 'workPlace' },
      };
    },
  });
}
