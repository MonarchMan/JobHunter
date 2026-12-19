import { convert } from 'html-to-text';
import { z } from 'zod';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createBeisenManufacturingAdapter } from '../../shared/beisen/adapter.js';
import { createInlinePagedJsonAdapter } from '../../shared/paged-json/adapter.js';
import { campus, companySourceMember, social } from './catalog.js';

const identity = z.object({
  id: z.number().int().positive(),
  languagesCode: z.literal('zh'),
  status: z.literal('2'),
  recruitType: z.literal(1),
});
const campusJob = identity.extend({
  positionName: z.string().trim().min(1),
  positionDesc: z.string(),
  deliverQualification: z.string().nullish(),
  workAddress: z.string().trim().nullish(),
});
const socialAdapter = createBeisenManufacturingAdapter(
  { name: '节卡机器人', slug: 'jaka' },
  social.host,
  social.channel,
  { portal: social, direction: 'ClassificationOne' },
);

/** 同公司两站复用行内正文适配器。校招按中文站点的公开职位编号区分同一页中的各个岗位。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'jaka.social': (registry) => {
      registry.register(socialAdapter);
    },
    'jaka.campus': (registry) => {
      registry.register(
        createInlinePagedJsonAdapter({
          metadata: {
            ...socialAdapter.metadata,
            key: 'jaka.campus',
            canonicalEntryUrl: campus,
            officialHosts: ['www.jaka.com'],
            recruitmentType: 'campus',
            capabilities: { detail: 'inline', pagination: 'none', transport: 'json' },
          },
          configSchema: z.object({}).strict(),
          // 官网一次返回全部岗位，校验已发布、校园和中文三个边界，不抓取外部投递表单。
          pageSize: () => Number.MAX_SAFE_INTEGER,
          request: ({ requestId, signal, timeoutMs }) => ({
            sourceKey: 'jaka.campus',
            requestId,
            signal,
            timeoutMs,
            allowedHosts: ['www.jaka.com'],
            url: 'https://www.jaka.com/prod-api/api/recruit/position/list',
            method: 'POST',
            responseType: 'json',
            headers: { 'content-type': 'application/json', languagesCode: 'zh' },
            body: JSON.stringify({ status: 2, recruitType: 1 }),
          }),
          parsePage(body) {
            const result = z
              .object({ code: z.literal(200), data: z.array(z.unknown()) })
              .parse(body);
            return { records: result.data, total: null, hasNext: false };
          },
          identifyRecord(value) {
            const row = identity.safeParse(value);
            return row.success ? { externalJobId: String(row.data.id), sourceUrl: campus } : null;
          },
          parseRecord: (row) => campusJob.parse(row),
          fields(row) {
            const description = convert(
              [row.positionDesc, row.deliverQualification].filter(Boolean).join('<br>'),
              { wordwrap: false },
            ).trim();
            return {
              externalJobId: String(row.id),
              title: row.positionName,
              description,
              ...(description ? {} : { missingOfficialBody: true }),
              detailUrl: campus,
              locations: row.workAddress ? [row.workAddress] : [],
              recruitmentCategory: 'campus',
            };
          },
        }),
      );
    },
  },
};
