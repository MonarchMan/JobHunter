import { z } from 'zod';
import { SourceError, type JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import type { SourceChannel } from '../../catalog/types.js';
import {
  createInlinePagedJsonAdapter,
  inlineBrowserDefaults,
} from '../../shared/paged-json/adapter.js';
import { companySourceMember, host, listing, listPath } from './catalog.js';
import { identifyJob, pageSize, parseJob, publicationDate } from './protocol.js';

/** 三种招聘性质独立采集。列表已含完整正文，禁止按职位逐条加载分享页。 */
function adapter(channel: SourceChannel): JobSourceAdapter<Record<string, never>, never> {
  const category = channel === 'intern' ? 'internship' : channel;
  const unavailable = (): never => {
    throw new SourceError('invalid_config', '乐鑫招聘需要官网匿名浏览器。');
  };
  return createInlinePagedJsonAdapter({
    metadata: {
      ...inlineBrowserDefaults,
      key: 'espressif.' + channel,
      company: { name: '乐鑫科技', slug: 'espressif' },
      recruitmentType: channel === 'social' ? 'social' : 'campus',
      canonicalEntryUrl: listing(channel),
      officialHosts: [host],
      capabilities: { detail: 'inline', pagination: 'page', transport: 'browser' },
    },
    configSchema: z.object({}).strict(),
    pageSize: () => pageSize,
    allowEmptyList: true,
    request: unavailable,
    parsePage: unavailable,
    browser: {
      listEndpointPath: listPath,
      responseShape: 'espressif-jobs',
      useDefaultPageInterval: true,
    },
    identifyRecord(value) {
      const identity = identifyJob(value);
      return identity && { ...identity, category };
    },
    parseRecord: (value) => parseJob(value, channel),
    fields(row) {
      const identity = identifyJob(row);
      if (!identity) throw new SourceError('parse_changed', '乐鑫职位缺少分享短码。');
      return {
        externalJobId: identity.externalJobId,
        title: row.title,
        description: row.description,
        taxonomyText: row.title + ' ' + row.family,
        locations: row.cities,
        recruitmentCategory: category,
        publishedAtMs: publicationDate(row.date),
        detailUrl: identity.sourceUrl,
        applyUrl: row.apply,
        provenance: {
          externalJobId: '.item-share[data-share]',
          description: '.item-desc-content',
          publishedAt: '.item-date',
          applyUrl: '.item-btn a[href]',
        },
      };
    },
  });
}

/** 公司运行时只注册明确核实过的三个分区。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'espressif.intern': (registry) => {
      registry.register(adapter('intern'));
    },
    'espressif.campus': (registry) => {
      registry.register(adapter('campus'));
    },
    'espressif.social': (registry) => {
      registry.register(adapter('social'));
    },
  },
};
