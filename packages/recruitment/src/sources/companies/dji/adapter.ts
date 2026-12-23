import { z } from 'zod';
import { mokaPageSize } from '../../catalog/official-page-size.js';
import { convert } from 'html-to-text';
import { SourceError, type JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import type { SourceChannel } from '../../catalog/types.js';
import { createInlinePagedJsonAdapter } from '../../shared/paged-json/adapter.js';
import { djiSites, parseDjiJob, parseDjiPage } from './protocol.js';

/** 大疆列表原生返回完整正文，类型依独立官方站点，不依据标题或 hireMode 猜测实习。 */
export function createDjiAdapter(
  channel: SourceChannel,
): JobSourceAdapter<Record<string, never>, never> {
  return createInlinePagedJsonAdapter({
    metadata: {
      key: `dji.${channel}`,
      version: '1.0.0',
      company: { slug: 'dji', name: '大疆' },
      recruitmentType: channel === 'social' ? 'social' : 'campus',
      canonicalEntryUrl: djiSites[channel],
      officialHosts: ['apply.careers.dji.com'],
      capabilities: { detail: 'inline', pagination: 'page', transport: 'browser' },
      defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
      externalIdFingerprintVersion: null,
    },
    configSchema: z.object({}).strict(),
    pageSize: () => mokaPageSize,
    request: () => {
      throw new SourceError(
        'access_blocked',
        'DJI requires its anonymous official browser client.',
      );
    },
    browser: {
      listEndpointPath: '/api/outer/ats-apply/website/jobs/v2',
      responseShape: 'dji-moka',
    },
    parsePage: parseDjiPage,
    parseRecord: parseDjiJob,
    categoryId(raw) {
      const id = parseDjiJob(raw).zhineng?.id;
      return id ? String(id) : null;
    },
    fields(row) {
      const description = convert(row.jobDescription, { wordwrap: false }).trim();
      if (!description) throw new SourceError('parse_changed', 'DJI official body is missing.');
      return {
        externalJobId: row.id,
        title: row.title,
        description,
        recruitmentCategory: channel === 'intern' ? 'internship' : channel,
        detailUrl: `${djiSites[channel]}#/job/${row.id}`,
        locations: row.locations.map((location) =>
          [location.country, location.provinceName, location.cityName].filter(Boolean).join('·'),
        ),
        department: row.department?.name ?? null,
        taxonomyText: row.zhineng?.name ?? row.title,
        educationText: row.education ?? null,
        provenance: {
          description: '$.jobDescription',
          recruitmentCategory: 'official independent recruitment portal',
          locations: '$.locations',
        },
      };
    },
  });
}
