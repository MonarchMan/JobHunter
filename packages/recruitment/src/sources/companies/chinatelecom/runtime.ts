import { convert } from 'html-to-text';
import { z } from 'zod';
import { SourceError, type SourceRequestContext } from '@jobhunter/recruitment/source-contracts';
import { officialSyncPageSize } from '../../catalog/official-page-size.js';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { isPlaceholderAtsBody } from '../../shared/normalization/ats-job-body.js';
import { parseChinaPublicationTime } from '../../shared/normalization/publication-time.js';
import {
  createRequiredJsonAdapter,
  parsePublic,
  type RequiredJsonConfig,
} from '../../shared/required-json/adapter.js';
import { campus, companySourceMember, intern } from './catalog.js';

const host = 'wejob.chinatelecom.com.cn';
const endpoint = 'https://' + host + '/wt/TELE/web/mode400/position/';
const name = z.string().trim().min(1);
const listed = z.object({
  PostId: z.number().int().positive(),
  PostName: name,
  OrgName: name,
  WorkPlace: z.string().trim(),
  ReleaseTime: name,
  RecruitType: z.number().int(),
  RecruitTypeName: name,
});
const list = z.object({
  rowIndex: z.number().int().positive(),
  rowSize: z.number().int().positive(),
  rowCount: z.number().int().nonnegative(),
  details: z.array(listed),
});
const detail = z.object({
  name,
  OrgName: name,
  workPlace: z.string().trim(),
  ReleaseTime: name,
  EducationName: z.string().nullish(),
  PostType: z.string().nullish(),
  workConcet: z.string().nullish(),
  serviceCondition: z.string().nullish(),
});

/** 公开官网只有岗位查询页。沿用原站按标题检索的链接格式，同名岗位由单位和地点区分。 */
function searchUrl(title: string, type: string): string {
  const params = JSON.stringify({
    postName: title,
    type,
    filters: { workCity: '', postType: '' },
    recruitProject: '',
    recruitProjectName: '',
  });
  const value = Buffer.from(params).toString('base64').replaceAll('/', '~2F');
  return campus + 'postinquiry?data=' + encodeURIComponent(value);
}

/** 同一招聘租户用数字代码分流，禁止将不同招聘类型的职位合并。 */
function createAdapter(channel: 'intern' | 'campus'): ReturnType<typeof createRequiredJsonAdapter> {
  const entryUrl = channel === 'intern' ? intern : campus;
  const category = channel === 'intern' ? 'internship' : 'campus';
  const type = channel === 'intern' ? '12' : '1';
  const label = channel === 'intern' ? '实习生招聘' : '校园招聘';
  /** 只访问匿名职位读接口，业务失败或登录跳转均不能据以判断空列表。 */
  async function read(
    context: SourceRequestContext<RequiredJsonConfig>,
    operation: 'list' | 'detail',
    params: Record<string, string>,
  ): Promise<unknown> {
    const response = await context.http.request({
      sourceKey: 'chinatelecom.' + channel,
      requestId: context.requestId,
      url: endpoint + operation,
      allowedHosts: [host],
      signal: context.signal,
      timeoutMs: context.timeoutMs,
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ recruitType: type, ...params }).toString(),
      responseType: 'json',
    });
    return parsePublic(
      z.object({ code: z.literal('00'), status: z.literal(1), data: z.unknown() }),
      response.body,
    ).data;
  }

  return createRequiredJsonAdapter({
    company: { slug: 'chinatelecom', name: '中国电信' },
    channel,
    entryUrl,
    hosts: [host],
    pageSize: officialSyncPageSize,
    allowEmptyList: true,
    detailUrl: () => entryUrl,
    async readPage(context, page, size) {
      // 1、按全集团的实际分页采集，不选定省公司、城市或招聘项目。
      const data = parsePublic(
        list,
        await read(context, 'list', {
          rowIndex: String(page),
          rowSize: String(size),
          org: '',
          postName: '',
          workPlace: '',
          jobCategory: '',
          recruitProject: '',
          keyWord: '',
        }),
      );
      if (
        data.rowIndex !== page ||
        data.details.some((r) => String(r.RecruitType) !== type || r.RecruitTypeName !== label)
      )
        throw new SourceError('parse_changed', 'China Telecom page or recruitment type differs.');
      return {
        total: data.rowCount,
        pageSize: data.rowSize,
        records: data.details.map((row) => ({ id: String(row.PostId), category, ...row })),
      };
    },
    async readDetail(context, id, raw) {
      // 2、详情不回显编号。先核对请求身份，再用标题、单位、地点和发布时间交叉核验。
      const summary = parsePublic(listed, raw);
      if (String(summary.PostId) !== id || String(summary.RecruitType) !== type)
        throw new SourceError('parse_changed', 'China Telecom listing identity differs.');
      const row = parsePublic(detail, await read(context, 'detail', { postId: id }));
      if (
        row.name !== summary.PostName ||
        row.OrgName !== summary.OrgName ||
        row.workPlace !== summary.WorkPlace ||
        row.ReleaseTime !== summary.ReleaseTime ||
        (row.workConcet === undefined && row.serviceCondition === undefined)
      )
        throw new SourceError('parse_changed', 'China Telecom detail differs from listing.');
      // 3、职责字段沿用官网拼写。单位名称和栏目标题不能作为有效正文。
      const missing = isPlaceholderAtsBody(row.workConcet, row.serviceCondition);
      return {
        externalJobId: id,
        recruitmentCategory: category,
        title: row.name,
        department: row.OrgName,
        locations: row.workPlace
          .split(/[、,，]/u)
          .map((v) => v.trim())
          .filter(Boolean),
        educationText: row.EducationName ?? null,
        taxonomyText: row.PostType?.trim() ? row.PostType : row.name,
        description:
          convert([row.workConcet, row.serviceCondition].filter(Boolean).join('<br><br>'), {
            wordwrap: false,
          }).trim() || row.OrgName,
        ...(missing ? { missingOfficialBody: true } : {}),
        detailUrl: searchUrl(row.name, type),
        publishedAtMs: parseChinaPublicationTime(row.ReleaseTime),
        provenance: {
          description: '$.data.workConcet + $.data.serviceCondition',
          recruitmentCategory: '$.data.details[].RecruitType',
          publishedAt: '$.data.ReleaseTime (Asia/Shanghai)',
        },
      };
    },
  });
}

/** 社招未在该门户开放，不把查询不到的类别注册为空来源。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'chinatelecom.intern': (registry) => {
      registry.register(createAdapter('intern'));
    },
    'chinatelecom.campus': (registry) => {
      registry.register(createAdapter('campus'));
    },
  },
};
