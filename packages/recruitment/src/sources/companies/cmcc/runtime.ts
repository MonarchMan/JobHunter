import { convert } from 'html-to-text';
import { z } from 'zod';
import { SourceError, type JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { isPlaceholderAtsBody } from '../../shared/normalization/ats-job-body.js';
import { parseChinaPublicationTime } from '../../shared/normalization/publication-time.js';
import {
  createInlinePagedJsonAdapter,
  inlineBrowserDefaults,
} from '../../shared/paged-json/adapter.js';
import { cmccPortals, companySourceMember } from './catalog.js';
import { cmccEndpoint, cmccPageSize, parseCmccRecord, type CmccKey } from './protocol.js';

/** 使用官网学历选项的编号，未知编号保持空值。 */
const degrees: Readonly<Record<string, string>> = {
  '10': '博士研究生',
  '15': '硕士研究生',
  '20': '研究生同等学力',
  '25': '大学本科',
  '30': '大学专科',
  '35': '中专',
  '40': '职高',
  '45': '技校',
  '50': '高中',
  '55': '初中及以下',
  '60': '无学历',
  '99': '其他',
};

/** 集团站列表已含职责与任职要求，无需再访问各下属公司的详情页。 */
function createAdapter(key: CmccKey): JobSourceAdapter<Record<string, never>, never> {
  const { url, category } = cmccPortals[key];
  const unavailable = (): never => {
    throw new SourceError('access_blocked', 'CMCC requires its anonymous official browser page.');
  };
  return createInlinePagedJsonAdapter({
    metadata: {
      ...inlineBrowserDefaults,
      key,
      company: { slug: 'cmcc', name: '中国移动' },
      recruitmentType: category === 'social' ? 'social' : 'campus',
      canonicalEntryUrl: url,
      officialHosts: ['job.10086.cn'],
      capabilities: { detail: 'inline', pagination: 'page', transport: 'browser' },
    },
    configSchema: z.object({}).strict(),
    pageSize: () => cmccPageSize,
    allowEmptyList: true,
    request: unavailable,
    parsePage: unavailable,
    browser: {
      listEndpointPath: cmccEndpoint,
      responseShape: 'cmcc-jobs',
      useDefaultPageInterval: true,
    },
    parseRecord: (value) => parseCmccRecord(value, key),
    fields(row) {
      return {
        externalJobId: row.id,
        title: row.name,
        recruitmentCategory: category,
        department: [
          ...new Set([row.companyShortName, row.company, row.department].filter(Boolean)),
        ].join(' / '),
        locations: [[row.province, row.city].filter(Boolean).join('·')].filter(Boolean),
        educationText: degrees[row.degree ?? ''] ?? null,
        description: convert(
          [row.description, row.dutyCondition].filter(Boolean).join('<br><br>'),
          {
            wordwrap: false,
          },
        ).trim(),
        ...(isPlaceholderAtsBody(row.description, row.dutyCondition)
          ? { missingOfficialBody: true }
          : {}),
        detailUrl: 'https://job.10086.cn/personal/job/detail.html?id=' + row.id,
        publishedAtMs: parseChinaPublicationTime(row.startTime),
        provenance: {
          description: '$.description + $.dutyCondition',
          recruitmentCategory: '$.type',
          publishedAt: '$.startTime (Asia/Shanghai)',
        },
      };
    },
  });
}

/** 三类招聘独立探活、同步和判断下架。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'cmcc.intern': (registry) => {
      registry.register(createAdapter('cmcc.intern'));
    },
    'cmcc.campus': (registry) => {
      registry.register(createAdapter('cmcc.campus'));
    },
    'cmcc.social': (registry) => {
      registry.register(createAdapter('cmcc.social'));
    },
  },
};
