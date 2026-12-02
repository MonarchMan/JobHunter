import { SourceError } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createMokaAdapter, createMokaCompanyRuntime } from '../../shared/moka/runtime.js';
import { companySourceMember } from './catalog.js';

/** 优先采用社招元数据；部分官网职位只在正文独立的「工作地点」一行列出地区。 */
export function createSungrowSocialAdapter(): ReturnType<typeof createMokaAdapter> {
  const entry = companySourceMember.catalog.find(({ channel }) => channel.type === 'social');
  const source = entry?.sources[0];
  if (!entry || !source) throw new SourceError('invalid_config', 'Missing Sungrow social portal.');
  const base = createMokaAdapter(
    { slug: entry.company.slug, name: entry.company.name },
    source.adapterKey,
    'social',
    source.baseUrl,
  );
  return {
    ...base,
    metadata: { ...base.metadata, recruitmentType: source.recruitmentType },
    async normalize(input, context) {
      const normalized = await base.normalize(input, context);
      if (normalized.job.locations.length) return normalized;
      const location = /^工作地点[：:][ \t]*([^\r\n]+)/mu
        .exec(normalized.job.description)?.[1]
        ?.trim();
      if (!location || /^[-—]+$/u.test(location)) return normalized;
      // 括号内属于同一地区的城市清单，顶层分隔符才划分不同地点。
      const locations = location
        .split(/[、，；,;](?![^（）()]*[）)])/u)
        .map((part) => part.trim())
        .filter(Boolean);
      return {
        ...normalized,
        job: { ...normalized.job, locations },
        provenance: { ...normalized.provenance, locations: '官网职位正文「工作地点」' },
      };
    },
  };
}

/** 两个独立门户分别登记；校园沿用标准的「工作城市」字段。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    ...createMokaCompanyRuntime(companySourceMember).adapters,
    'sungrow.social': (registry) => {
      registry.register(createSungrowSocialAdapter());
    },
  },
};
