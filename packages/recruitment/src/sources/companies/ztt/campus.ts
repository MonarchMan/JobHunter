import { z } from 'zod';
import { convert } from 'html-to-text';
import { SourceError } from '@jobhunter/recruitment/source-contracts';
import { campaignJobId, create51JobCampaign } from '../../shared/official-portal/51job-campaign.js';
import { companySourceMember } from './catalog.js';
import type { ParsedInlinePage } from '../../shared/paged-json/adapter.js';
const jobSchema = z.object({
  jobname: z.string().trim().min(1),
  info: z.string().trim().min(1),
  link: z.url(),
  mlink: z.url(),
});
/** 只解析官网静态职位数组及固定的四个字段，从不执行站点脚本。 */
export function parseZttCampus(value: unknown): ParsedInlinePage<z.infer<typeof jobSchema>> {
  const literal =
    typeof value === 'string'
      ? /(?:^|\n)\s*var\s+jobs\s*=\s*(\[[\s\S]*\]);\s*$/u.exec(value)?.[1]
      : null;
  if (!literal) throw new SourceError('parse_changed', 'ZTT campus job data missing.');
  const rows = JSON.parse(
    literal.replace(/^(\s*)(jobname|info|link|mlink):/gmu, '$1"$2":'),
  ) as unknown;
  const records = z.array(jobSchema).parse(rows);
  return { records, total: null, hasNext: false };
}
/** 岗位正文内嵌在企业校招专题中，PC 和手机投递链接均需指向同一租户与职位。 */
export function createZttCampusAdapter(): ReturnType<typeof create51JobCampaign> {
  return create51JobCampaign(
    companySourceMember,
    'js/jobs.js',
    jobSchema,
    parseZttCampus,
    (row, entry) => {
      const link = new URL(row.link),
        mobile = new URL(row.mlink);
      const id = campaignJobId(link, '8928843');
      if (
        mobile.origin !== 'https://xym.51job.com' ||
        mobile.searchParams.get('ctmid') !== '8928843' ||
        mobile.searchParams.get('jobid') !== id
      )
        throw new SourceError('parse_changed', 'ZTT campus employer or job identity changed.');
      const description = convert(row.info, { wordwrap: false }).trim();
      const location = description.split('工作地点：').at(1)?.trim();
      return {
        externalJobId: id,
        title: row.jobname,
        description,
        detailUrl: entry,
        applyUrl: link.href,
        recruitmentCategory: 'campus',
        locations: location
          ? location
              .replace(/^国内遍布/u, '')
              .replace(/[。.]$/u, '')
              .split(/[、，]|及全国/u)
              .filter(Boolean)
          : [],
        provenance: { description: '企业校招专题职位数组 info', locations: 'info.工作地点' },
      };
    },
  );
}
