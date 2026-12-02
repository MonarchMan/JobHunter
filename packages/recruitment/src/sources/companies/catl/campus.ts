import { z } from 'zod';
import {
  SourceError,
  type DiscoveredJob,
  type DiscoveryCoverage,
  type DiscoveryDiagnostics,
  type DiscoveryEvent,
} from '@jobhunter/recruitment/source-contracts';
import { createMokaAdapter } from '../../shared/moka/runtime.js';
import { catlCampusPortals } from './catalog.js';

const listing = z.object({
  id: z.uuid(),
  category: z.literal('campus'),
  portals: z.array(z.enum(['global', 'phd', 'ctp', 'technical'])).min(1),
});

/** 宁德时代四个校招专题共用租户内职位 UUID，首个发布入口提供详情，所有实际专题随职位保留。 */
export function createCatlCampusAdapter(): ReturnType<typeof createMokaAdapter> {
  const portals = catlCampusPortals.map((portal) => ({
    ...portal,
    adapter: createMokaAdapter(
      { slug: 'catl', name: '宁德时代' },
      'catl.campus',
      'campus',
      portal.url,
      undefined,
      // 全球、博士、CTP 标题均以地点开头；专业技术先列职能，由独立「工作地点」字段取值。
      portal.key !== 'technical',
    ),
  }));
  const main = portals[0];
  if (!main) throw new SourceError('invalid_config', 'CATL campus portals missing.');
  return {
    ...main.adapter,
    async *discover(context): AsyncIterable<DiscoveryEvent> {
      const jobs = new Map<string, { first: DiscoveredJob; portals: string[] }>();
      const portalCounts: NonNullable<DiscoveryDiagnostics['portalCounts']>[number][] = [];
      let pages = 0;
      let overlap = 0;
      let reliable = true;
      let changed = false;
      let reason: string | null = null;
      // 1、先枚举各专题的真实分页，再按首见顺序交付合并后的岗位及归属。
      for (const portal of portals) {
        const remaining = context.config.maximumPages - pages;
        if (remaining <= 0) {
          reason ??= 'maximum_pages_reached';
          break;
        }
        let coverage: DiscoveryCoverage = 'unknown';
        let count = 0;
        let portalPages = 0;
        for await (const event of portal.adapter.discover({
          ...context,
          config: { maximumPages: remaining },
        })) {
          if (event.type === 'job') {
            const existing = jobs.get(event.job.externalJobId);
            if (existing) {
              overlap++;
              existing.portals.push(portal.key);
            } else jobs.set(event.job.externalJobId, { first: event.job, portals: [portal.key] });
            count++;
          } else if (event.type === 'page') {
            portalPages++;
            yield { type: 'page', page: ++pages, discoveredCount: jobs.size };
          } else {
            coverage = event.coverage;
            reliable &&= event.diagnostics?.absenceReliable === true;
            changed ||= event.diagnostics?.totalChanged === true;
            if (coverage !== 'complete')
              reason ??= event.diagnostics?.reason ?? 'portal_incomplete';
          }
        }
        portalCounts.push({
          key: portal.key,
          pages: portalPages,
          discoveredCount: count,
          coverage,
        });
        if (coverage !== 'complete') reason ??= 'portal_incomplete';
      }
      for (const { first, portals: membership } of jobs.values()) {
        yield {
          type: 'job',
          job: {
            ...first,
            raw: { id: first.externalJobId, category: 'campus', portals: membership },
          },
        };
      }
      // 2、专题间的自然重叠不影响完整性。任一专题中断、重复翻页或官网总数变化均禁止推断下架。
      yield {
        type: 'complete',
        cursor: null,
        coverage: reason ? 'partial' : 'complete',
        pages,
        discoveredCount: jobs.size,
        diagnostics: {
          reason,
          retryable: false,
          expectedCount: null,
          discoveredCount: jobs.size,
          fetchedPages: pages,
          duplicateIds: overlap,
          totalChanged: changed,
          absenceReliable: reason === null && reliable,
          portalCounts,
        },
      };
    },
    async fetchDetail(job, context) {
      const raw = listing.parse(job.raw);
      const first = portals.find((entry) => entry.key === raw.portals[0]);
      if (
        !first?.adapter.fetchDetail ||
        raw.id !== job.externalJobId ||
        job.sourceUrl !== first.url.replace('#/jobs', '#/job/' + raw.id)
      )
        throw new SourceError(
          'parse_changed',
          'CATL campus job does not belong to its first portal.',
        );
      const detail = await first.adapter.fetchDetail(job, context);
      return {
        ...detail,
        sourcePrivateJson: { ...detail.sourcePrivateJson, portals: raw.portals },
      };
    },
    async normalize(input, context) {
      const normalized = await main.adapter.normalize(input, context);
      return {
        ...normalized,
        sourcePrivateJson: { portals: listing.parse(input.discovered.raw).portals },
      };
    },
    async healthCheck(context) {
      for (const portal of portals.slice(1)) {
        const health = await portal.adapter.healthCheck(context);
        if (health.status !== 'healthy') return health;
      }
      return main.adapter.healthCheck(context);
    },
  };
}
