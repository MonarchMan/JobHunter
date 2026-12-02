import {
  SourceError,
  canonicalizeOfficialUrl,
  type DiscoveryEvent,
  type JobSourceAdapter,
  type SourceRequestContext,
} from '@jobhunter/recruitment/source-contracts';
import { parseNormalizedJob } from '@jobhunter/recruitment/domain';
import { normalizeJobTaxonomy } from '../../shared/normalization/job-taxonomy.js';
import type { SourceChannel } from '../../catalog/types.js';
import {
  createRequiredJsonAdapter,
  type RequiredJsonConfig,
} from '../../shared/required-json/adapter.js';
import type { InlineJobFields } from '../../shared/paged-json/adapter.js';
import {
  parseSmicDetail,
  parseSmicInternRedirect,
  parseSmicList,
  smicDetailUrl,
  smicHost,
  type SmicListPage,
} from './protocol.js';

/** 三个旧版官网分区共享详情生命周期，分页依据来自 HTML 的实际下一页。 */
export function createSmicAdapter(
  channel: SourceChannel,
): JobSourceAdapter<RequiredJsonConfig, InlineJobFields> {
  const key = `smic.${channel}`;
  const entryUrl = `https://${smicHost}/${channel}`;
  /** 所有列表与详情都经过宿主 HTTP 白名单和来源限流。 */
  async function readHtml(
    context: SourceRequestContext<RequiredJsonConfig>,
    url: string,
  ): Promise<string> {
    const response = await context.http.request<string>({
      sourceKey: key,
      requestId: context.requestId,
      url,
      allowedHosts: [smicHost],
      signal: context.signal,
      timeoutMs: context.timeoutMs,
      responseType: 'text',
    });
    if (typeof response.body !== 'string')
      throw new SourceError('parse_changed', 'SMIC HTML response changed.');
    return response.body;
  }
  const readPage = async (
    context: SourceRequestContext<RequiredJsonConfig>,
    page: number,
  ): Promise<SmicListPage> =>
    parseSmicList(await readHtml(context, `${entryUrl}?PageIndex=${String(page)}`), channel, page);
  /** 历史实习可能跳转到社会模板，统一读取详情后才确定实际招聘类型。 */
  async function readDetail(
    context: SourceRequestContext<RequiredJsonConfig>,
    id: string,
  ): Promise<InlineJobFields> {
    let html = await readHtml(context, smicDetailUrl(channel, id));
    if (channel === 'intern') html = await readHtml(context, parseSmicInternRedirect(html, id));
    return parseSmicDetail(html, channel, id);
  }
  const adapter = createRequiredJsonAdapter({
    company: { slug: 'smic', name: '中芯国际' },
    channel,
    entryUrl,
    hosts: [smicHost],
    pageSize: 10,
    async readPage(context, page) {
      const result = await readPage(context, page);
      // 探活只需有效首页，完整同步使用下面的 HTML 页码证据，不估算官方总数。
      return { records: [...result.records], total: result.records.length };
    },
    readDetail,
    detailUrl: (id) => smicDetailUrl(channel, id),
  });
  return {
    ...adapter,
    metadata: {
      ...adapter.metadata,
      capabilities: { ...adapter.metadata.capabilities, transport: 'html' },
    },
    async fetchDetail(job, context) {
      return readDetail(context, job.externalJobId);
    },
    normalize(input, context) {
      const fields = input.detail;
      if (fields?.externalJobId !== input.discovered.externalJobId || !fields.description.trim())
        throw new SourceError('parse_changed', 'SMIC full official detail is required.');
      const taxonomy = normalizeJobTaxonomy(fields.taxonomyText ?? fields.title);
      const url = canonicalizeOfficialUrl(fields.detailUrl, [smicHost]);
      // 保留列表的来源归属，但明确实习用工优先于分区；不从标题或学历猜测校招。
      return Promise.resolve({
        job: parseNormalizedJob({
          companyId: context.companyId,
          sourceId: context.sourceId,
          externalJobId: fields.externalJobId,
          title: fields.title,
          department: null,
          jobFamily: taxonomy.jobFamily,
          jobSubfamily: taxonomy.jobSubfamily,
          recruitmentCategory: fields.recruitmentCategory,
          locations: [...(fields.locations ?? [])],
          employmentType: fields.employmentType ?? null,
          experienceText: null,
          educationText: fields.educationText ?? null,
          description: fields.description,
          detailUrl: url,
          applyUrl: url,
          publishedAt: null,
        }),
        provenance: fields.provenance ?? {},
        sourcePrivateJson: {},
      });
    },
    async *discover(context): AsyncIterable<DiscoveryEvent> {
      const seen = new Set<string>();
      let page = 1;
      let fetched = 0;
      let duplicates = 0;
      let terminal = false;
      let changed = false;
      let lastPage: number | null = null;
      // 1、逐页校验官网页码；2、按官方 ID 发布摘要；3、到明确末页才允许缺失推断。
      while (fetched < context.config.maximumPages) {
        const result = await readPage(context, page);
        fetched++;
        lastPage ??= result.lastPage;
        changed ||= lastPage !== result.lastPage;
        for (const row of result.records) {
          if (seen.has(row.id)) {
            duplicates++;
            continue;
          }
          seen.add(row.id);
          yield { type: 'job', job: { externalJobId: row.id, sourceUrl: row.sourceUrl, raw: row } };
        }
        yield { type: 'page', page, discoveredCount: seen.size };
        if (result.nextPage === null) {
          terminal = true;
          break;
        }
        page = result.nextPage;
      }
      const reason = !terminal ? 'maximum_pages_reached' : duplicates ? 'duplicate_ids' : null;
      yield {
        type: 'complete',
        coverage: reason ? 'partial' : 'complete',
        cursor: null,
        pages: fetched,
        discoveredCount: seen.size,
        diagnostics: {
          reason,
          retryable: false,
          expectedCount: null,
          duplicateIds: duplicates,
          totalChanged: changed,
          absenceReliable: terminal && !duplicates && !changed,
        },
      };
    },
  };
}
