import { convert } from 'html-to-text';
import { z } from 'zod';
import { SourceError } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createScriptedAdapter } from '../../shared/scripted/adapter.js';
import { campusEntry, companySourceMember } from './catalog.js';

const number = z.string().regex(/^CC\d+J\d+$/u);
const title = z.string().trim().min(1);
const list = z.object({
  code: z.literal(200),
  message: z.literal('success'),
  data: z.object({
    pageInfo: z.object({
      pageIndex: z.number().int().positive(),
      pageSize: z.number().int().positive(),
      totalNum: z.number().int().nonnegative(),
    }),
    jobList: z.array(
      z.object({
        company: z.object({
          companyId: z.literal(105347),
          campusOrgName: title,
          slaveDisplayOrgName: z.literal('中国联通'),
        }),
        job: z.object({
          id: z.number().int().positive(),
          jobNumber: number,
          positionSourceType: z.literal(2),
          employmentType: z.literal(5),
          title: z.unknown(),
          detail: z.unknown(),
          cityName: z.unknown(),
          minEducationName: z.unknown(),
          url: z.string(),
          deliveryPath: z.string().nullish().catch(null),
        }),
      }),
    ),
  }),
});
const recordSchema = z.object({
  id: number,
  title,
  description: title.transform((html) => convert(html, { wordwrap: false }).trim()).pipe(title),
  department: title,
  cityName: z.string(),
  education: z.string().nullish(),
  jobFamily: title,
  deliveryPath: z.string().nullable(),
});
const detailUrl = (id: string): string => 'https://xiaoyuan.zhaopin.com/job/' + id;
const deliveryUrl = (id: string): string =>
  'https://campus1.zhaopin.com/Resume/CheckIntoApp?pid=' + id;

/** 智联专题返回全部正文。只信任该集团的校招编号及与编号一致的公开职位链接。 */
export function parseUnicomPage(body: unknown): {
  items: Record<string, unknown>[];
  total: number;
  page: number;
  pageSize: number;
  terminal: boolean;
} {
  const { pageInfo, jobList } = list.parse(body).data;
  const items = jobList.map(({ company, job }) => {
    if (!job.jobNumber.endsWith('J' + String(job.id)) || job.url !== detailUrl(job.jobNumber))
      throw new SourceError('parse_changed', 'Unicom job number differs from detail URL.');
    return {
      id: job.jobNumber,
      title: job.title,
      jobFamily: job.title,
      description: job.detail,
      department: company.campusOrgName,
      cityName: job.cityName,
      education: job.minEducationName,
      // 投递地址必须与已核实的职位编号完整匹配，避免透传第三方跳转或其他职位链接。
      deliveryPath: job.deliveryPath === deliveryUrl(job.jobNumber) ? job.deliveryPath : null,
    };
  });
  return {
    items,
    total: pageInfo.totalNum,
    page: pageInfo.pageIndex,
    pageSize: pageInfo.pageSize,
    terminal: items.length < pageInfo.pageSize,
  };
}

/** 请求只限定集团和校招专题，保留全部省份及职位方向。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'unicom.campus': (registry) => {
      const adapter = createScriptedAdapter({
        key: 'unicom.campus',
        company: { name: '中国联通', slug: 'unicom' },
        recruitmentType: 'campus',
        fixedRecruitmentCategory: 'campus',
        hosts: [
          'zglt.zhaopin.com',
          'fe.zhaopin.com',
          'xiaoyuan.zhaopin.com',
          'campus1.zhaopin.com',
        ],
        entryUrl: campusEntry,
        recordSchema,
        allowEmptyList: true,
        identity: (value) => z.object({ id: number }).safeParse(value).data?.id ?? null,
        includeHttpRecord: (row) => !/^联通(?:数字科技有限公司|数科)/u.test(String(row.department)),
        jobUrl: (_, id) => detailUrl(id),
        applyUrl: (row) => (typeof row.deliveryPath === 'string' ? row.deliveryPath : null),
        request({ requestId, signal, timeoutMs, page, config }) {
          return {
            sourceKey: 'unicom.campus',
            requestId,
            signal,
            timeoutMs,
            url: 'https://fe.zhaopin.com/grace/api/dsc/search-job-list',
            allowedHosts: ['fe.zhaopin.com'],
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              orgNumbers: ['105347'],
              jobSource: 2,
              pageIndex: page,
              pageSize: config.pageSize,
              orgDepartmentIds: [],
              campusParentDepartmentIds: '',
              workRegionIds: '',
              jobTypes: '',
              priorityMajors: '',
              customTags: '',
            }),
            responseType: 'json',
          };
        },
        readCountedHttpPage: parseUnicomPage,
      });
      registry.register({
        ...adapter,
        metadata: { ...adapter.metadata, defaultRateLimit: { requestsPerMinute: 60, burst: 1 } },
      });
    },
  },
};
