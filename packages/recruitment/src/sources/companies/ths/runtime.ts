import { z } from 'zod';
import { SourceError, type AdapterRegistry } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import type { SourceChannel } from '../../catalog/types.js';
import { createScriptedAdapter } from '../../shared/scripted/adapter.js';
import { companySourceMember } from './catalog.js';

const host = 'campus.10jqka.com.cn';
const origin = 'https://' + host;
const identity = z.object({ id: z.number().int().positive() });
const job = identity.extend({
  name: z.string().trim().min(1),
  intro: z.string().nullish(),
  requirement: z.string().nullish(),
  apply_type_first: z.string().nullish(),
  apply_colony_name: z.string().nullish(),
  base: z.string().trim(),
});
const pageSchema = z.object({
  success: z.literal(true),
  erro_code: z.literal('0'),
  ex_data: z.object({
    success: z.literal(true),
    current: z.number().int().positive(),
    size: z.number().int().positive(),
    total: z.number().int().nonnegative(),
    apply_show_do_list: z.array(
      z.looseObject({
        apply_recruitment_series_id: z.number().int(),
        apply_recruitment_series_name: z.string(),
      }),
    ),
  }),
});

/** 招聘系列取自同花顺官方字典。专项计划未给出逐条性质，不能按标题猜测。 */
const series = {
  intern: new Map([[54, '日常实习']]),
  campus: new Map([
    [61, '2027届校园招聘'],
    [55, '云软件校招'],
  ]),
  social: new Map([[56, '社招']]),
};

/** 同时验证业务状态、页码与招聘系列。只用真实短页确认结束，不按官网总数提前停止。 */
export function parseThsPage(
  body: unknown,
  channel: SourceChannel,
): { items: unknown[]; total: number; page: number; pageSize: number; terminal: boolean } {
  const data = pageSchema.parse(body).ex_data;
  const items = data.apply_show_do_list;
  for (const row of items) {
    if (series[channel].get(row.apply_recruitment_series_id) !== row.apply_recruitment_series_name)
      throw new SourceError('parse_changed', 'THS recruitment series changed.');
  }
  return {
    items,
    total: data.total,
    page: data.current,
    pageSize: data.size,
    terminal: items.length < data.size,
  };
}

/** 三个渠道均从官网列表获取完整职责和要求，保留官网点击职位时的原始分区详情链接。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: Object.fromEntries(
    companySourceMember.catalog.flatMap(({ company, channel, sources }) =>
      sources.map((source) => [
        source.adapterKey,
        (registry: AdapterRegistry) => {
          const social = channel.type === 'social';
          const adapter = createScriptedAdapter({
            key: source.adapterKey,
            company: { name: company.name, slug: company.slug },
            recruitmentType: source.recruitmentType,
            fixedRecruitmentCategory: channel.type === 'intern' ? 'internship' : channel.type,
            entryUrl: source.baseUrl,
            hosts: [host],
            identity(value) {
              const result = identity.safeParse(value);
              return result.success ? String(result.data.id) : null;
            },
            recordSchema: job.transform((row) => ({
              ...row,
              description: row.intro,
              jobFamily: row.apply_type_first,
              department: row.apply_colony_name,
              location: row.base,
            })),
            jobUrl: (_, id) =>
              social
                ? origin + '/jobSocial/detail?id=' + id + '&type=social'
                : origin + '/job/detail?id=' + id,
            request({ requestId, signal, timeoutMs, page, config }) {
              const params = new URLSearchParams({
                applyName: '',
                bases: '',
                page: String(page),
                pageCount: String(config.pageSize),
                applyColonyId: '',
                applyRecruitmentSeriesIds: social ? '' : [...series[channel.type].keys()].join(','),
                type: social ? 'social' : 'school',
              });
              return {
                sourceKey: source.adapterKey,
                requestId,
                signal,
                timeoutMs,
                url: origin + '/api/v3/school_recruitment/apply/apply_list?' + params.toString(),
                allowedHosts: [host],
                responseType: 'json',
              };
            },
            readCountedHttpPage: (body) => parseThsPage(body, channel.type),
          });
          registry.register({
            ...adapter,
            metadata: { ...adapter.metadata, defaultRateLimit: source.defaultRateLimit },
          });
        },
      ]),
    ),
  ),
};
