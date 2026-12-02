import { z } from 'zod';
import { convert } from 'html-to-text';
import { SourceError, type JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import { createInlinePagedJsonAdapter } from '../../shared/paged-json/adapter.js';
import { campusEntry } from './catalog.js';

/** 岗位仅在项目内的公司分栏中展开；官网按职位提供独立投递链接。 */
const record = z.object({
  ctmid: z.literal('8893084'),
  coid: z.literal('9882581'),
  jobid: z.string().regex(/^\d+$/),
  jobname: z.string().trim().min(1),
  coname: z.string().trim().min(1),
  poscode: z.string().regex(/^\d*$/),
  jobinfo: z.string().trim().min(1),
  workareaname: z.string(),
  degreefrom: z.string(),
  term: z.string(),
  divisionName: z.string().trim().min(1).nullable(),
});

/** 由浏览器读取项目全部在招记录和官网展开正文，按项目和职位 ID 校验后归一化。 */
export function createCxtcCampusAdapter(): JobSourceAdapter<Record<string, never>, never> {
  const requiresBrowser = (): never => {
    throw new SourceError('access_blocked', 'XTC campus jobs require the official project page.');
  };
  return createInlinePagedJsonAdapter({
    metadata: {
      key: 'cxtc.campus',
      version: '1.0.0',
      company: { slug: 'cxtc', name: '厦钨' },
      recruitmentType: 'campus',
      canonicalEntryUrl: campusEntry,
      officialHosts: ['campus.51job.com', 'xyz.51job.com'],
      capabilities: { detail: 'inline', pagination: 'none', transport: 'browser' },
      defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: z.object({}).strict(),
    pageSize: () => 1,
    allowEmptyList: true,
    request: requiresBrowser,
    parsePage: requiresBrowser,
    browser: {
      listEndpointPath: '/job_list.php',
      responseShape: 'cxtc-campus',
      operationTimeoutMs: 600_000,
    },
    parseRecord: (raw) => record.parse(raw),
    fields(row) {
      const applyUrl = `https://xyz.51job.com/external/apply.aspx?jobid=${row.jobid}&ctmid=${row.ctmid}`;
      return {
        externalJobId: row.jobid,
        title: row.jobname,
        description: convert(row.jobinfo, { wordwrap: false }).trim(),
        recruitmentCategory: 'campus',
        locations: row.workareaname.trim() ? [row.workareaname.trim()] : [],
        department: row.divisionName,
        educationText: row.degreefrom.trim() || null,
        employmentType: row.term.trim() || null,
        // 没有分栏的岗位没有官网展开页，此时保留其仍可定位该职位的官方链接。
        detailUrl: row.divisionName ? `${campusEntry}?company=${row.poscode}` : applyUrl,
        applyUrl,
        provenance: {
          description: 'resultbody.jobinfo',
          department: '官网 poscode 对应分公司',
          recruitmentCategory: '厦门钨业全球校园招聘专题',
        },
      };
    },
  });
}
