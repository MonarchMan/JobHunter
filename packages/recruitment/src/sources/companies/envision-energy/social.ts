import { SourceError, type SourceRequestContext } from '@jobhunter/recruitment/source-contracts';
import { attribute, descendants, select, text } from '../../shared/official-portal/html.js';
import {
  createRequiredJsonAdapter,
  type RequiredJsonConfig,
} from '../../shared/required-json/adapter.js';

const host = 'careers.envision-energy.com';
export const socialEntry = 'https://careers.envision-energy.com/en_US/careersmarketplace';
/** 来自该站独立 Country 栏的已核实名称；未知值保留原文供地域策略判断。 */
const regions = new Map([
  ['China', '中国'],
  ['India', '海外·印度'],
  ['France', '海外·法国'],
  ['Germany', '海外·德国'],
  ['United Kingdom of Great Britain and Northern Ireland', '海外·英国'],
  ['Korea, Republic of', '海外·韩国'],
]);

/** 远景独立社招门户按官网数字职位编号读取 HTML，核对 Open Graph 正式链接。 */
export function createEnvisionSocialAdapter(): ReturnType<typeof createRequiredJsonAdapter> {
  async function html(
    context: SourceRequestContext<RequiredJsonConfig>,
    url: string,
  ): Promise<string> {
    const response = await context.http.request<string>({
      url,
      allowedHosts: [host],
      sourceKey: 'envision-energy.social',
      requestId: context.requestId,
      signal: context.signal,
      timeoutMs: context.timeoutMs,
      responseType: 'text',
    });
    if (typeof response.body !== 'string' || new URL(response.url).hostname !== host)
      throw new SourceError('parse_changed', 'Envision recruitment HTML identity changed.');
    return response.body;
  }
  const detailUrl = (id: string): string => `${socialEntry}/JobDetail/${id}`;
  const adapter = createRequiredJsonAdapter({
    company: { slug: 'envision-energy', name: '远景能源' },
    channel: 'social',
    entryUrl: socialEntry,
    hosts: [host],
    pageSize: 10,
    detailUrl,
    async readPage(context, page, size) {
      const offset = (page - 1) * size;
      const body = await html(
        context,
        page === 1 ? socialEntry : `${socialEntry}/SearchJobs/?jobOffset=${String(offset)}`,
      );
      const controls = select(body, 'div.list-controls--bottom')[0];
      if (!controls)
        throw new SourceError('parse_changed', 'Envision result navigation is missing.');
      const records = select(body, 'h3.article__header__text__title').map((title) => {
        const link = descendants(title, 'a')[0];
        const linkUrl = link && attribute(link, 'href');
        const id =
          linkUrl &&
          /^https:\/\/careers\.envision-energy\.com\/en_US\/careersmarketplace\/JobDetail\/[^/?#]+\/(\d+)$/u.exec(
            new URL(linkUrl, socialEntry).href,
          )?.[1];
        if (!id) throw new SourceError('parse_changed', 'Envision list job identity changed.');
        return { id, category: 'social' as const };
      });
      const summary = text(controls).replace(/\s+/gu, ' ').trim();
      const total = /([\d,]+)\s+results?\b/iu.exec(summary)?.[1];
      if (!records.length && !/\b(?:0 results|no results)\b/iu.test(summary))
        throw new SourceError('parse_changed', 'Envision empty result is unconfirmed.');
      const offsets = descendants(controls, 'a').flatMap((link) => {
        const target = new URL(attribute(link, 'href') ?? '', socialEntry);
        const value = target.searchParams.get('jobOffset');
        return target.hostname === host && value && /^\d+$/u.test(value) ? [Number(value)] : [];
      });
      const hasNext = offsets.some((n) => n > offset);
      if (hasNext && !offsets.includes(offset + records.length))
        throw new SourceError('parse_changed', 'Envision next page offset changed.');
      const pageSize = page === 1 ? Math.max(1, records.length) : size;
      return {
        records,
        pageSize,
        hasNext,
        total: total ? Number(total.replaceAll(',', '')) : null,
      };
    },
    async readDetail(context, id) {
      if (!/^\d+$/u.test(id)) throw new SourceError('invalid_config', 'Invalid Envision job ID.');
      const body = await html(context, detailUrl(id));
      const metadata = select(body, 'meta[property="og:url"]')[0];
      const canonical = metadata && attribute(metadata, 'content');
      if (!canonical?.startsWith(socialEntry + '/JobDetail/') || !canonical.endsWith('/' + id))
        throw new SourceError('parse_changed', 'Envision canonical detail identity differs.');
      const fields = new Map(
        select(body, 'div.article__content__view__field').map((field) => {
          const [label, value] = field.children.filter((child) => child.type === 'tag');
          return [label && text(label).trim(), value && text(value).trim()];
        }),
      );
      const title = fields.get('Name');
      const description = [fields.get('Job Responsibility'), fields.get('Job Requirements')]
        .filter(Boolean)
        .join('\n\n');
      if (!title || !description)
        throw new SourceError('parse_changed', 'Envision detail title or body is missing.');
      const country = fields.get('Country') ?? '';
      return {
        externalJobId: id,
        title,
        description,
        detailUrl: canonical,
        recruitmentCategory: 'social',
        locations: [
          ...new Set(
            [
              fields.get('City'),
              fields.get('State/Province'),
              regions.get(country) ?? country,
            ].filter((v): v is string => Boolean(v)),
          ),
        ],
        department: fields.get('Department') ?? null,
        provenance: {
          description: 'Job Responsibility + Job Requirements',
          recruitmentCategory: '官方社会招聘门户',
        },
      };
    },
  });
  return {
    ...adapter,
    metadata: {
      ...adapter.metadata,
      capabilities: { ...adapter.metadata.capabilities, transport: 'html' as const },
    },
  };
}
