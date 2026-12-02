import { z } from 'zod';
import type { SourceChannel } from '../../catalog/types.js';
import type { JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import type { InlineJobFields } from '../../shared/paged-json/adapter.js';
import { SourceError, type SourceRequestContext } from '@jobhunter/recruitment/source-contracts';
import {
  createRequiredJsonAdapter,
  parsePublic,
  type RequiredJsonConfig,
} from '../../shared/required-json/adapter.js';

/** 地平线官网链接的社招与校园套件；实习属于校园套件的独立类型。 */
export const horizonSites = {
  intern: { suite: 'SU6409ef49bef57c635fd390a6', type: 12, path: 'interns' },
  campus: { suite: 'SU6409ef49bef57c635fd390a6', type: 1, path: 'school' },
  social: { suite: 'SU64819a4f2f9d2433ba8b043a', type: 2, path: 'social' },
} as const;
const rowSchema = z.object({
  postId: z.string().regex(/^[a-f0-9]+$/),
  postName: z.string().min(1),
  recruitType: z.number().int(),
  workPlaceStr: z.string(),
  company: z.string(),
  department: z.string().nullish(),
  postTypeName: z.string().nullish(),
  educationStr: z.string().nullish(),
});
/** 大易公开接口采用 form body；业务状态失败不能作为空列表。 */
async function request(
  channel: SourceChannel,
  context: SourceRequestContext<RequiredJsonConfig>,
  suite: string,
  operation: string,
  body: Record<string, string>,
): Promise<unknown> {
  const result = (
    await context.http.request({
      sourceKey: `horizon.${channel}`,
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
    throw new SourceError('parse_changed', 'Horizon public request failed.');
  return envelope.data;
}
/** 官方套件含地瓜机器人等招聘主体，保留发布公司，避免误标为地平线本体部门。 */
export function createHorizonAdapter(
  channel: SourceChannel,
): JobSourceAdapter<RequiredJsonConfig, InlineJobFields> {
  const read = request.bind(null, channel);
  const site = horizonSites[channel];
  const category = channel === 'intern' ? 'internship' : channel;
  const entryUrl = `https://wecruit.hotjob.cn/${site.suite}/pb/${site.path}.html`;
  const detailUrl = (id: string): string =>
    `https://wecruit.hotjob.cn/${site.suite}/pb/posDetail.html?postId=${encodeURIComponent(id)}&postType=${channel === 'intern' ? 'intern' : channel === 'campus' ? 'campus' : 'society'}`;
  return createRequiredJsonAdapter({
    company: { slug: 'horizon', name: '地平线' },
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
        throw new SourceError('parse_changed', 'Horizon page or channel differs.');
      return {
        total: data.pageForm.dataCount,
        pageSize: data.pageForm.pageSize,
        records: data.pageForm.pageData.map((r) => ({ id: r.postId, category })),
      };
    },
    async readDetail(context, id) {
      const r = parsePublic(
        rowSchema.extend({
          workContent: z.string().trim().min(1),
          serviceCondition: z.string().trim().min(1),
        }),
        await read(context, site.suite, 'listPositionDetail', { postId: id }),
      );
      if (r.recruitType !== site.type)
        throw new SourceError('parse_changed', 'Horizon detail channel differs.');
      return {
        externalJobId: r.postId,
        title: r.postName,
        description: `招聘主体：${r.company}\n\n工作职责\n${r.workContent}\n\n任职要求\n${r.serviceCondition}`,
        detailUrl: detailUrl(r.postId),
        recruitmentCategory: category,
        locations: r.workPlaceStr.split(/[、,，]/),
        department: [r.company, r.department].filter(Boolean).join(' / '),
        taxonomyText: r.postTypeName ?? r.postName,
        educationText: r.educationStr ?? null,
        provenance: {
          description: '$.company + $.workContent + $.serviceCondition',
          recruitmentCategory: '$.recruitType',
        },
      };
    },
  });
}
