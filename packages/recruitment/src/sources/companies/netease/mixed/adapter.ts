import type { JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import { createInlinePagedJsonAdapter } from '../../../shared/paged-json/index.js';
import {
  neteaseConfigSchema,
  neteaseJobSchema,
  neteasePageSchema,
  type NeteaseConfig,
  type NeteaseJob,
} from './schemas.js';

const hosts = ['hr.163.com'] as const;
const entryUrl = 'https://hr.163.com/job-list.html';
const identitySchema = neteaseJobSchema.pick({ id: true, name: true, workType: true });
const detailUrl = (id: NeteaseJob['id']): string =>
  `https://hr.163.com/job-detail.html?id=${String(id)}&lang=zh`;

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function category(job: Pick<NeteaseJob, 'workType' | 'name'>): 'internship' | 'social' {
  return job.workType === '1' || /实习|intern/i.test(job.name) ? 'internship' : 'social';
}

/** 混合门户 positionType 字典；校招独立站不使用此表。 */
const postTypes = new Map([
  ['技术', '01'],
  ['游戏策划', '02'],
  ['游戏程序', '03'],
  ['游戏艺术', '04'],
  ['游戏测试', '05'],
  ['产品', '06'],
  ['人工智能', '07'],
  ['运营', '08'],
  ['用户体验及设计', '11'],
  ['项目管理', '12'],
  ['市场', '16'],
  ['销售', '21'],
  ['内容', '26'],
  ['客服', '31'],
  ['电商', '41'],
  ['职能支持', '51'],
  ['高管', '56'],
  ['教育', '57'],
  ['企业服务', '58'],
  ['其他', '00,99'],
]);

/** 入口按官网职类并集查询，实习分流仍在完整分页校验后执行。 */
export function createNeteaseAdapter(): JobSourceAdapter<NeteaseConfig, never> {
  return createInlinePagedJsonAdapter({
    metadata: {
      key: 'netease.mixed',
      version: '1.0.1',
      company: { slug: 'netease', name: '网易' },
      recruitmentType: 'mixed',
      canonicalEntryUrl: entryUrl,
      officialHosts: [...hosts],
      capabilities: { detail: 'inline', pagination: 'page', transport: 'browser' },
      defaultRateLimit: { requestsPerMinute: 12, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: neteaseConfigSchema,
    categoryId(raw) {
      const name = neteaseJobSchema.safeParse(raw).data?.firstPostTypeName;
      return name ? (postTypes.get(name) ?? null) : null;
    },
    browser: {
      listEndpointPath: '/api/hr163/position/queryPage',
      responseShape: 'netease-jobs',
      useDefaultPageInterval: true,
    },
    pageSize: (config) => config.pageSize,
    request: ({ config, page, requestId, signal, timeoutMs }) => ({
      sourceKey: 'netease.mixed',
      requestId,
      url: 'https://hr.163.com/api/hr163/position/queryPage',
      allowedHosts: hosts,
      signal,
      timeoutMs,
      method: 'POST',
      responseType: 'json',
      headers: {
        'content-type': 'application/json',
        origin: 'https://hr.163.com',
        referer: entryUrl,
      },
      body: JSON.stringify({
        currentPage: page,
        pageSize: config.pageSize,
        ...(config.keyword ? { keyword: config.keyword } : {}),
      }),
    }),
    parsePage: (body) => {
      const parsed = neteasePageSchema.parse(body).data;
      return { records: parsed.list, total: parsed.total };
    },
    identifyRecord(value) {
      const row = identitySchema.safeParse(value);
      if (!row.success) return null;
      return {
        externalJobId: String(row.data.id),
        sourceUrl: detailUrl(row.data.id),
        category: category(row.data),
      };
    },
    parseRecord: (value) => neteaseJobSchema.parse(value),
    fields: (job: NeteaseJob) => ({
      externalJobId: String(job.id),
      title: job.name,
      department: job.firstDepName ?? job.productName ?? null,
      taxonomyText: job.firstPostTypeName ?? job.name,
      recruitmentCategory: category(job),
      locations: job.workPlaceNameList,
      employmentType: category(job) === 'internship' ? '实习' : '全职',
      experienceText: job.reqWorkYearsName ?? null,
      educationText: job.reqEducationName ?? null,
      description: `职位描述\n${job.description}\n\n职位要求\n${job.requirement}`,
      detailUrl: detailUrl(job.id),
      publishedAtMs: job.updateTime ?? null,
      provenance: {
        title: '$.name',
        locations: '$.workPlaceNameList',
        description: '$.description+$.requirement',
      },
      sourcePrivateJson: { productName: job.productName ?? null, beeUrl: job.beeUrl ?? null },
    }),
  });
}
