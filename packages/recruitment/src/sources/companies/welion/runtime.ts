import { z } from 'zod';
import { officialSyncPageSize as pageSize } from '../../catalog/official-page-size.js';
import { convert } from 'html-to-text';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createInlinePagedJsonAdapter } from '../../shared/paged-json/adapter.js';
import { companySourceMember } from './catalog.js';

const jobSchema = z.object({
  id: z.number().int().positive(),
  title: z.string().trim().min(1),
  place: z.string().nullable(),
  description: z.string(),
  requirements: z.string().nullable(),
  is_deleted: z.boolean(),
  is_disabled: z.boolean(),
});
const apiHost = '2501-admin.liuuu.net';
const entry = companySourceMember.catalog.find((item) => item.channel.type === 'social')
  ?.sources[0];
if (!entry) throw new Error('卫蓝招聘目录缺少社会招聘入口。');

/** 官网在职位卡片中展开详情；保留官方 ID，详情链接回到同一公开列表。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'welion.social': (registry) => {
      registry.register(
        createInlinePagedJsonAdapter({
          metadata: {
            key: entry.adapterKey,
            version: '0.1.0',
            company: { slug: 'welion', name: '卫蓝' },
            canonicalEntryUrl: entry.baseUrl,
            officialHosts: ['www.welion.tech', apiHost],
            recruitmentType: 'mixed',
            capabilities: { detail: 'inline', pagination: 'page', transport: 'json' },
            defaultRateLimit: entry.defaultRateLimit,
            externalIdFingerprintVersion: null,
          },
          configSchema: z.object({}).strict(),
          allowEmptyList: true,
          pageSize: () => pageSize,
          request: ({ page, requestId, signal, timeoutMs }) => ({
            sourceKey: entry.adapterKey,
            requestId,
            signal,
            timeoutMs,
            url: `https://${apiHost}/v1/jobs?is_deleted=false&lang=zh-CN&size=${String(pageSize)}&page=${String(page)}`,
            allowedHosts: [apiHost],
            responseType: 'json',
          }),
          parsePage(body) {
            const page = z
              .object({
                code: z.literal(0),
                data: z.array(jobSchema),
                meta: z.object({
                  total: z.number().int().nonnegative(),
                  more: z.boolean(),
                  size: z.literal(pageSize),
                }),
              })
              .parse(body);
            return { records: page.data, total: page.meta.total, hasNext: page.meta.more };
          },
          parseRecord: (row) => jobSchema.parse(row),
          skipRecord: (row) => row.is_deleted || row.is_disabled,
          fields: (row) => ({
            externalJobId: String(row.id),
            title: row.title,
            detailUrl: entry.baseUrl,
            description: convert([row.description, row.requirements].filter(Boolean).join('<br>'), {
              wordwrap: false,
            }).trim(),
            locations: row.place ? [row.place] : [],
          }),
        }),
      );
    },
  },
};
