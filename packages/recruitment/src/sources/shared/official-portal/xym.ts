import { convert } from 'html-to-text';
import { z } from 'zod';
import { SourceError } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceMember } from '../../catalog/industry-package.js';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createInlinePagedJsonAdapter } from '../paged-json/adapter.js';

/** 校园网申页以项目 GUID 区分主体，以 JobID 定位页面、eHireJobID 定位申请表。 */
export const xymSummary = z.object({
  JobID: z.uuid(),
  eHireJobID: z.string().regex(/^\d+$/),
  CjobName: z.string().trim().min(1),
});
export const xymDetail = xymSummary.extend({
  JobAreaName: z.string(),
  DegreeName: z.string(),
  CJobInfo: z.string().trim().min(1),
  OrgName: z.string(),
  Term: z.string(),
  Url: z.string(),
});

/** 网申职位列表与详情在官网页面首次加载后生成；由浏览器操作官方分页。 */
export function createXymCampusRuntime(
  member: CompanySourceMember,
  ctmId: string,
): CompanySourceRuntime {
  const channel = member.catalog.find((entry) => entry.channel.type === 'campus');
  const source = channel?.sources[0];
  if (!channel || !source) throw new TypeError('Missing official campus project.');
  const host = 'xym.51job.com';
  const unavailable = (): never => {
    throw new SourceError('access_blocked', 'Campus project requires its official web page.');
  };
  const key = source.adapterKey;
  return {
    member,
    adapters: {
      [key]: (registry) => {
        registry.register(
          createInlinePagedJsonAdapter({
            metadata: {
              key,
              version: '1.0.0',
              company: { slug: member.key, name: channel.company.name },
              canonicalEntryUrl: source.baseUrl,
              officialHosts: [host],
              recruitmentType: 'campus',
              capabilities: { detail: 'inline', pagination: 'page', transport: 'browser' },
              defaultRateLimit: source.defaultRateLimit,
              externalIdFingerprintVersion: null,
            },
            configSchema: z.object({}).strict(),
            pageSize: () => 10,
            allowEmptyList: true,
            request: unavailable,
            parsePage: unavailable,
            browser: {
              listEndpointPath: '/VueData/Jobs.ashx',
              responseShape: '51job-campus-project',
              operationTimeoutMs: 600_000,
            },
            parseRecord: (value) => xymDetail.parse(value),
            fields(row) {
              const apply = new URL(row.Url, source.baseUrl);
              if (
                apply.host !== host ||
                apply.searchParams.get('ctmid') !== ctmId ||
                apply.searchParams.get('jobid') !== row.eHireJobID
              )
                throw new SourceError(
                  'parse_changed',
                  'Campus project or application identity differs.',
                );
              const detailUrl =
                source.baseUrl.replace('#/search?', '#/detail?') + '&JobID=' + row.JobID;
              return {
                externalJobId: row.eHireJobID,
                title: row.CjobName,
                description: convert(row.CJobInfo, { wordwrap: false }).trim(),
                detailUrl,
                applyUrl: apply.href,
                department: row.OrgName.trim() || null,
                locations: row.JobAreaName.trim() ? [row.JobAreaName.trim()] : [],
                educationText: row.DegreeName.trim() || null,
                employmentType: row.Term.trim() || null,
                recruitmentCategory: 'campus',
                provenance: {
                  description: 'CJobInfo',
                  recruitmentCategory: '企业校园招聘网申专题',
                },
              };
            },
          }),
        );
      },
    },
  };
}
