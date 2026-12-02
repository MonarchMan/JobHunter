import { z } from 'zod';
import { convert } from 'html-to-text';
import { SourceError } from '@jobhunter/recruitment/source-contracts';
import { campaignJobId, create51JobCampaign } from '../../shared/official-portal/51job-campaign.js';
import { companySourceMember } from './catalog.js';
import type { ParsedInlinePage } from '../../shared/paged-json/adapter.js';

const jobSchema = z.object({
  name: z.string().trim().min(1),
  value: z.string().trim().min(1),
  attr3: z.url(),
});

/** 专题脚本先声明 JSON 数组，再绑定界面交互；只解析数据声明。 */
export function parseHyperstrongCampus(
  value: unknown,
): ParsedInlinePage<z.infer<typeof jobSchema>> {
  const data =
    typeof value === 'string'
      ? /^\s*var\s+joblist\s*=\s*(\[[\s\S]*?\])\s*(?:;|\r*\n)(?=\s*(?:\/\/|\$\(|$))/u.exec(
          value,
        )?.[1]
      : null;
  if (!data) throw new SourceError('parse_changed', 'Hyperstrong campus job data missing.');
  return { records: z.array(jobSchema).parse(JSON.parse(data)), total: null, hasNext: false };
}

/** 职位标题可以同名，每条职位以自己的投递编号和正文内的工作地点独立入库。 */
export function createHyperstrongCampusAdapter(): ReturnType<typeof create51JobCampaign> {
  return create51JobCampaign(
    companySourceMember,
    'js/job.js',
    jobSchema,
    parseHyperstrongCampus,
    (row, entry) => {
      const link = new URL(row.attr3);
      const description = convert(row.value, { wordwrap: false }).trim();
      const location = /(?:^|\n)工作地点[：:]\s*([^\n]+)/u.exec(description)?.[1]?.trim();
      return {
        externalJobId: campaignJobId(link, '8011511'),
        title: row.name,
        description,
        detailUrl: entry,
        applyUrl: link.href,
        recruitmentCategory: 'campus',
        locations: location?.split(/[、，]/u) ?? [],
        provenance: { description: '专题 joblist.value', locations: '职位正文工作地点' },
      };
    },
  );
}
