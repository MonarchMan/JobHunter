import { z } from 'zod';
import { convert } from 'html-to-text';
import { SourceError } from '@jobhunter/recruitment/source-contracts';
import { parsePublic } from '../../shared/required-json/adapter.js';
/** 官网固定匿名列表入口，不复制 iframe 中的临时 _s.crb 参数。 */
export const jcetSapEntry =
  'https://career15.sapsf.cn/career?company=JCET&career_ns=job_listing_summary';
/** 仅使用公开数字职位 ID 构造详情，不携带职位密钥或会话签名。 */
export function jcetSapDetail(id: string): string {
  if (!/^\d+$/.test(id)) throw new SourceError('parse_changed', 'JCET public job ID differs.');
  return `https://career15.sapsf.cn/career?company=JCET&career_ns=job_listing&career_job_req_id=${id}&selected_lang=zh_CN&rcm_site_locale=zh_CN`;
}
/** 列表采集只返回可展示的职位字段，不能保存 jobReqSecKey 等内部值。 */
export const jcetSapJobSchema = z.object({
  id: z.string().regex(/^\d+$/),
  title: z.string().trim().min(1),
  locations: z.array(z.string()),
  department: z.string().nullable(),
  taxonomy: z.string().nullable(),
});
/** SAP 中立公开列表条目。 */
export type JcetSapJob = z.infer<typeof jcetSapJobSchema>;
/** 江阴是县级市，补充明确行政归属以供现有国内地区筛选识别，其他官网地点保持原值。 */
export function jcetLocation(location: string): string {
  return location === '江阴' ? '江苏省·无锡市·江阴市' : location;
}
/** 从官方列表回显确认容量、页号与总数，并剥离非公开字段。 */
export function parseJcetSapPage(
  value: unknown,
  page: number,
): { records: JcetSapJob[]; total: number } {
  const data = parsePublic(
    z.object({
      results: z.object({
        options: z.object({
          pagination: z.object({
            currentPage: z.number().int(),
            pageSize: z.number().int(),
            totalCount: z.number().int().nonnegative(),
          }),
        }),
        postings: z.array(
          z.object({
            id: z.number().int().positive(),
            title: z.string().trim().min(1),
            otherValues: z.array(
              z.array(z.object({ fieldId: z.string(), shortVal: z.string().nullable() })),
            ),
          }),
        ),
      }),
    }),
    value,
  );
  if (
    data.results.options.pagination.currentPage !== page ||
    data.results.options.pagination.pageSize !== 150 ||
    data.results.postings.length > 150
  )
    throw new SourceError('parse_changed', 'JCET SAP pagination differs.');
  return {
    total: data.results.options.pagination.totalCount,
    records: data.results.postings.map((job) => {
      const fields = job.otherValues.flat();
      const place = fields.find((f) => f.fieldId === 'location_obj')?.shortVal;
      let locations: string[] = [];
      if (place) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(place);
        } catch {
          throw new SourceError('parse_changed', 'JCET SAP location changed.');
        }
        const location = parsePublic(z.tuple([z.string(), z.number(), z.string()]), parsed)[2];
        locations = location ? [jcetLocation(location)] : [];
      }
      return {
        id: String(job.id),
        title: convert(job.title, { wordwrap: false }).trim(),
        locations,
        department: fields.find((f) => f.fieldId === 'legalEntity_obj')?.shortVal ?? null,
        taxonomy: fields.find((f) => f.fieldId === 'filter1')?.shortVal ?? null,
      };
    }),
  };
}
/** 只采用详情岗位语义章节，不把人才理念和合规模板当作岗位正文。 */
export function parseJcetSapBody(html: string, id: string): string {
  if (
    !html.includes('joqReqDescription') ||
    !html.includes('externalPosting') ||
    !new RegExp(`career_job_req_id(?:=|%3D)${id}(?:[&"'\\s]|%26)`).test(html)
  )
    throw new SourceError('parse_changed', 'JCET SAP detail identity or structure differs.');
  const sections = [...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>([\s\S]*?)(?=<h2\b|$)/gi)];
  let recognized = 0;
  const body: string[] = [];
  for (const section of sections) {
    const title = convert(section[1] ?? '', { wordwrap: false }).trim();
    if (!/^(主要职责|任职资格|Job Responsibilities|Qualification)$/i.test(title)) continue;
    recognized++;
    // 章节正文是标题后首个内容 div，末尾后续包装和页面脚本不纳入正文。
    const fragment = /^\s*<\/div>\s*<div\b[^>]*>([\s\S]*?)<\/div>/i.exec(section[2] ?? '')?.[1];
    if (fragment === undefined)
      throw new SourceError('parse_changed', 'JCET SAP body section changed.');
    const text = convert(fragment, { wordwrap: false }).trim();
    if (text) body.push(`${title}\n${text}`);
  }
  if (!recognized)
    throw new SourceError('parse_changed', `JCET SAP job body sections are missing (${id}).`);
  return body.join('\n\n');
}
/** 正常加载的官网运行时就绪条件，不读取会话或职位密钥。 */
export function jcetSapReady(): boolean {
  return (
    typeof (globalThis as unknown as { AjaxService?: { getMBeanInstance?: unknown } }).AjaxService
      ?.getMBeanInstance === 'function'
  );
}
/** 在官网上下文调用固定公开列表客户端；参数仅控制分页和排序。 */
export function invokeJcetSap(page: number): Promise<unknown> {
  const root = globalThis as unknown as {
    AjaxService: {
      getMBeanInstance(name: string): {
        search(
          options: unknown,
          handlers: { callback: (value: unknown) => void; errorHandler: (error: unknown) => void },
        ): void;
      };
    };
  };
  return new Promise((resolve, reject) => {
    root.AjaxService.getMBeanInstance('careerJobSearchController').search(
      {
        pagination: {
          currentPage: page,
          startRow: (page - 1) * 150 + 1,
          endRow: page * 150,
          pageSize: 150,
          totalCount: 0,
          increaseCandSummaryPagination: false,
        },
        sortByColumn: 'JOB_POSTING_DATE',
        sortOrder: 'DESC',
      },
      { callback: resolve, errorHandler: reject },
    );
  });
}
