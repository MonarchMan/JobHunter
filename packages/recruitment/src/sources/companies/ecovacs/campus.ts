import { z } from 'zod';
import { SourceError, type SourceRequestContext } from '@jobhunter/recruitment/source-contracts';
import {
  createRequiredJsonAdapter,
  parsePublic,
  type RequiredJsonConfig,
  type RequiredJsonSummary,
} from '../../shared/required-json/adapter.js';
import type { InlineJobFields } from '../../shared/paged-json/adapter.js';
import { campusEntry, campusRate } from './catalog.js';

const hosts = ['xy.liepin.com', 'www.liepin.com'];
const link = /^https:\/\/www\.liepin\.com\/lptjob\/([1-9]\d*)$/u;
const categories = z.array(
  z.object({ positions: z.array(z.object({ link: z.string().regex(link) })) }),
);
const groups = z.object({
  group: z.object({ name: z.literal('科沃斯集团总部'), categories }),
  ecovacs: z.object({ name: z.literal('科沃斯(ECOVACS)'), categories }),
});
const posting = z.object({
  '@type': z.literal('JobPosting'),
  title: z.string().trim().min(1),
  identifier: z.object({ propertyID: z.literal('liepin.com'), value: z.string() }),
  url: z.string().regex(link),
  hiringOrganization: z.object({
    name: z.literal('科沃斯'),
    sameAs: z.literal('https://www.liepin.com/company/9277742/'),
  }),
  jobLocation: z.object({ address: z.object({ addressRegion: z.string().trim().min(1) }) }),
  educationRequirements: z.string().optional(),
  experienceRequirements: z.string().optional(),
  description: z.string().trim().min(20).max(200000),
});

/** 只读取公开专题的静态数据及指定编号的详情，不请求推荐职位或个人会话。 */
async function read(
  context: SourceRequestContext<RequiredJsonConfig>,
  url: string,
): Promise<string> {
  const response = await context.http.request<string>({
    sourceKey: 'ecovacs.campus',
    url,
    allowedHosts: hosts,
    requestId: context.requestId,
    signal: context.signal,
    timeoutMs: context.timeoutMs,
    responseType: 'text',
  });
  if (response.url !== url || /<title>\s*安全中心/u.test(response.body))
    throw new SourceError('access_blocked', '科沃斯校招专题需要验证或发生跳转。');
  return response.body;
}

/** 职位清单是一个静态 JSON 赋值，只解析数据。集团的添可品牌独立招聘。 */
export function campusRecords(body: string): RequiredJsonSummary[] {
  const json = /^const\s+JOBS\s*=\s*(\{[\s\S]*\})\s*;?$/u.exec(body.trim())?.[1];
  if (!json) throw new SourceError('parse_changed', '科沃斯校招专题结构发生变化。');
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new SourceError('parse_changed', '科沃斯校招职位清单格式异常。');
  }
  const { group, ecovacs } = parsePublic(groups, value);
  const ids = new Set<string>();
  for (const category of [...group.categories, ...ecovacs.categories]) {
    for (const item of category.positions) ids.add(item.link.slice(item.link.lastIndexOf('/') + 1));
  }
  if (!ids.size) throw new SourceError('parse_changed', '科沃斯校招专题未确认在招清单。');
  return [...ids].map((id) => ({ id, category: 'campus' }));
}

/** 下线模板仍显示其他公司的推荐岗位。必须同时核实请求编号和页面中的独立编号。 */
export function campusDetail(html: string, id: string): InlineJobFields {
  if (
    html.includes('该职位已暂停招聘') &&
    html.includes(`href="https://m.liepin.com/lptjob/${id}"`)
  )
    throw new SourceError('not_found', '科沃斯校招职位已暂停招聘。', { closedJobId: id });
  const rows: unknown[] = [];
  for (const match of html.matchAll(
    /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/giu,
  )) {
    const raw = match[1];
    if (!raw?.includes('JobPosting')) continue;
    try {
      rows.push(JSON.parse(raw));
    } catch {
      throw new SourceError('parse_changed', '科沃斯校招职位正文格式异常。');
    }
  }
  const [row] = parsePublic(z.tuple([posting]), rows);
  if (row.identifier.value !== id || row.url !== detailUrl(id))
    throw new SourceError('parse_changed', '科沃斯校招职位编号与详情不一致。');
  return {
    externalJobId: id,
    title: row.title,
    recruitmentCategory: 'campus',
    description: row.description,
    locations: [row.jobLocation.address.addressRegion],
    educationText: row.educationRequirements ?? null,
    experienceText: row.experienceRequirements ?? null,
    detailUrl: row.url,
    provenance: { description: 'JobPosting.description', locations: 'jobLocation.address' },
  };
}

/** 固定专题详情域名，列表不能指定任意请求地址。 */
function detailUrl(id: string): string {
  if (!/^[1-9]\d*$/u.test(id)) throw new SourceError('parse_changed', '校招职位编号异常。');
  return 'https://www.liepin.com/lptjob/' + id;
}

/** 校园专题一次返回全部分区。详情按委托站点限频并使用统一的必需详情处理流程。 */
export function createEcovacsCampusAdapter(): ReturnType<typeof createRequiredJsonAdapter> {
  const base = createRequiredJsonAdapter({
    company: { slug: 'ecovacs', name: '科沃斯' },
    channel: 'campus',
    entryUrl: campusEntry,
    hosts,
    pageSize: 1,
    detailUrl,
    async readPage(context) {
      const records = campusRecords(await read(context, campusEntry + 'js/jobs.js'));
      return { records, pageSize: records.length, total: records.length, hasNext: false };
    },
    async readDetail(context, id) {
      return campusDetail(await read(context, detailUrl(id)), id);
    },
  });
  return {
    ...base,
    metadata: {
      ...base.metadata,
      defaultRateLimit: campusRate,
      capabilities: { detail: 'required', pagination: 'none', transport: 'html' },
    },
  };
}
