import { z } from 'zod';
import { convert } from 'html-to-text';
import type { SourceChannel } from '../../catalog/types.js';
import type { JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import type { InlineJobFields } from '../../shared/paged-json/adapter.js';
import { SourceError, type SourceRequestContext } from '@jobhunter/recruitment/source-contracts';
import {
  createRequiredJsonAdapter,
  parsePublic,
  type RequiredJsonConfig,
} from '../../shared/required-json/adapter.js';

/** 大易官方套件的招聘类型和固定列表页面。 */
export interface DayeeSite {
  readonly suite: string;
  readonly type: number;
  readonly path: string;
}
/** 同一公司的三个逻辑渠道映射，不由适配器猜测套件身份。 */
export type DayeeSites = Readonly<Record<SourceChannel, DayeeSite>>;
const rowSchema = z.object({
  postId: z.string().regex(/^[a-f0-9]+$/),
  postName: z.string().min(1),
  recruitType: z.number().int(),
  workPlaceStr: z.string().nullish(),
  workPlaceList: z.array(z.object({ name: z.string() })).nullish(),
  company: z.string(),
  department: z.string().nullish(),
  postTypeName: z.string().nullish(),
  educationStr: z.string().nullish(),
  education: z.string().nullish(),
});
/** 大易公开接口采用 form body；业务状态失败不能作为空列表。 */
async function request(
  sourceKey: string,
  context: SourceRequestContext<RequiredJsonConfig>,
  suite: string,
  operation: string,
  body: Record<string, string>,
): Promise<unknown> {
  const result = (
    await context.http.request({
      sourceKey,
      requestId: context.requestId,
      url: `https://wecruit.hotjob.cn/wecruit/positionInfo/${operation}/${suite}?iSaJAx=isAjax&request_locale=zh_CN`,
      allowedHosts: ['wecruit.hotjob.cn'],
      signal: context.signal,
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body).toString(),
      responseType: 'json',
      timeoutMs: context.timeoutMs,
    })
  ).body;
  const envelope = parsePublic(
    z.object({ state: z.string(), type: z.string(), data: z.unknown() }),
    result,
  );
  if (envelope.state !== '200' || envelope.type !== 'success')
    throw new SourceError('parse_changed', 'Dayee public request failed.');
  return envelope.data;
}
/** 复用大易公开列表及必需详情，保留招聘主体、部门和完整职位正文。 */
export function createDayeeAdapter(
  company: { slug: string; name: string },
  sites: DayeeSites,
  channel: SourceChannel,
): JobSourceAdapter<RequiredJsonConfig, InlineJobFields> {
  const read = request.bind(null, `${company.slug}.${channel}`);
  const site = sites[channel];
  const category = channel === 'intern' ? 'internship' : channel;
  const entryUrl = `https://wecruit.hotjob.cn/${site.suite}/pb/${site.path}.html`;
  const detailUrl = (id: string): string =>
    `https://wecruit.hotjob.cn/${site.suite}/pb/posDetail.html?postId=${encodeURIComponent(id)}&postType=${channel === 'intern' ? 'intern' : channel === 'campus' ? 'campus' : 'society'}`;
  return createRequiredJsonAdapter({
    company,
    channel,
    entryUrl,
    hosts: ['wecruit.hotjob.cn'],
    pageSize: 12,
    detailUrl,
    async readPage(context, page, pageSize) {
      const data = parsePublic(
        z.object({
          pageForm: z.object({
            pageData: z.array(rowSchema),
            dataCount: z.number().int().nonnegative(),
            currentPage: z.number().int(),
            pageSize: z.number().int().positive(),
          }),
        }),
        await read(context, site.suite, 'listPosition', {
          isFrompb: 'true',
          recruitType: String(site.type),
          pageSize: String(pageSize),
          currentPage: String(page),
        }),
      );
      if (
        data.pageForm.currentPage !== page ||
        data.pageForm.pageData.some((r) => r.recruitType !== site.type)
      )
        throw new SourceError('parse_changed', 'Dayee page or channel differs.');
      return {
        total: data.pageForm.dataCount,
        pageSize: data.pageForm.pageSize,
        records: data.pageForm.pageData.map((r) => ({ id: r.postId, category })),
      };
    },
    async readDetail(context, id) {
      const r = parsePublic(
        rowSchema.extend({
          workContent: z.string().nullish(),
          serviceCondition: z.string().nullish(),
        }),
        await read(context, site.suite, 'listPositionDetail', { postId: id }),
      );
      if (r.recruitType !== site.type)
        throw new SourceError('parse_changed', 'Dayee detail channel differs.');
      // 部分官网将职责与要求合并在 workContent，不要求不存在的独立要求字段。
      const duty = convert(r.workContent ?? '', { wordwrap: false }).trim();
      const requirement = convert(r.serviceCondition ?? '', { wordwrap: false }).trim();
      if (!duty && !requirement)
        throw new SourceError('parse_changed', 'Dayee official job body is missing.');
      return {
        externalJobId: r.postId,
        title: r.postName,
        description: [
          `招聘主体：${r.company}`,
          duty && `工作职责\n${duty}`,
          requirement && `任职要求\n${requirement}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        detailUrl: detailUrl(r.postId),
        recruitmentCategory: category,
        locations:
          r.workPlaceStr?.split(/[、,，]/).filter(Boolean) ??
          r.workPlaceList?.map((place) => place.name).filter(Boolean) ??
          [],
        department: [r.company, r.department].filter(Boolean).join(' / '),
        taxonomyText: r.postTypeName ?? r.postName,
        educationText: r.educationStr ?? r.education ?? null,
        provenance: {
          description: '$.company + $.workContent + $.serviceCondition',
          recruitmentCategory: '$.recruitType',
        },
      };
    },
  });
}
