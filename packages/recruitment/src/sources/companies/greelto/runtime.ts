import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { officialSyncPageSize } from '../../catalog/official-page-size.js';
import { companySourceMember } from './catalog.js';
import { z } from 'zod';
import { createRequiredJsonAdapter, parsePublic } from '../../shared/required-json/adapter.js';

const api = 'http://oa-app.zhyle.com:8088/job/';
const apiHost = new URL(api).hostname;
const detailUrl = (id: string): string =>
  'http://www.greelto.com/YLRecruitmentWeb/detailsInfo.html?id=' + encodeURIComponent(id);

/** 官网的 type 区分三个公开职位列表，内部招聘栏目不参与发现。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: Object.fromEntries(
    companySourceMember.catalog.flatMap(({ channel, sources }) =>
      sources.map((source) => {
        const category = channel.type === 'campus' ? 'campus' : 'social';
        const type = Number(new URL(source.baseUrl).searchParams.get('type'));
        const adapter = createRequiredJsonAdapter({
          key: source.adapterKey,
          company: { slug: 'greelto', name: '格力钛' },
          channel: category,
          entryUrl: source.baseUrl,
          hosts: [new URL(source.baseUrl).hostname, apiHost],
          pageSize: officialSyncPageSize,
          allowEmptyList: true,
          detailUrl,
          async readPage(context, page, pageSize, categoryIds) {
            const response = await context.http.request({
              sourceKey: source.adapterKey,
              requestId: context.requestId,
              signal: context.signal,
              timeoutMs: context.timeoutMs,
              url: api + 'getPositionList',
              allowedHosts: [apiHost],
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                type: String(type),
                page,
                pageSize,
                ...(categoryIds?.length === 1 ? { positionType: categoryIds[0] } : {}),
              }),
              responseType: 'json',
            });
            // records 表示职位总数，total 表示页数；按实际返回的短页结束。
            const { data } = parsePublic(
              z.object({
                status: z.literal(200),
                data: z.object({
                  page: z.literal(page),
                  records: z.number().int().nonnegative(),
                  rows: z.array(
                    z.object({
                      jobId: z.string().min(1),
                      type: z.literal(type),
                      positionType: z.string().min(1).nullish().catch(null),
                    }),
                  ),
                }),
              }),
              response.body,
            );
            return {
              records: data.rows.map((row) => ({
                id: row.jobId,
                category,
                ...(row.positionType ? { direction: row.positionType } : {}),
              })),
              total: data.records,
            };
          },
          async readDetail(context, id) {
            const response = await context.http.request({
              sourceKey: source.adapterKey,
              requestId: context.requestId,
              signal: context.signal,
              timeoutMs: context.timeoutMs,
              url: api + 'getPositionById?positionId=' + encodeURIComponent(id),
              allowedHosts: [apiHost],
              responseType: 'json',
            });
            const { data } = parsePublic(
              z.object({
                status: z.literal(200),
                data: z.object({
                  jobInfo: z.object({
                    id: z.literal(id),
                    type: z.literal(type),
                    position: z.string().trim().min(1),
                    workAddressDetail: z.string().nullable(),
                  }),
                  positionDutyList: z.array(z.string()),
                  positionRequestList: z.array(z.string()),
                }),
              }),
              response.body,
            );
            return {
              externalJobId: id,
              title: data.jobInfo.position,
              description: [...data.positionDutyList, ...data.positionRequestList]
                .join('\n')
                .trim(),
              locations: data.jobInfo.workAddressDetail ? [data.jobInfo.workAddressDetail] : [],
              detailUrl: detailUrl(id),
              recruitmentCategory: category,
            };
          },
        });
        return [
          source.adapterKey,
          (registry) => {
            // 员工专场无有效分类样本，保留原入口。
            const summary = z.object({ direction: z.string().min(1) });
            registry.register(
              type === 3
                ? adapter
                : {
                    ...adapter,
                    singleCategoryOnly: true,
                    categoryId: (raw) => summary.safeParse(raw).data?.direction ?? null,
                  },
            );
          },
        ] as const;
      }),
    ),
  ),
};
