import { z } from 'zod';
import { SourceError } from '@jobhunter/recruitment/source-contracts';
import { parsePublic } from '../../shared/required-json/adapter.js';
import { cmccPortals } from './catalog.js';

/** 官网分页组件固定每页 20 条，不手工构造或重放列表请求。 */
export const cmccPageSize = 20;
export const cmccEndpoint = '/job-app/job/searchJobs.do';
export type CmccKey = keyof typeof cmccPortals;

const query = z.object({
  pageNo: z.number().int().positive(),
  pageSize: z.literal(cmccPageSize),
  type: z.number().int(),
  key: z.literal(''),
  companyId: z.literal(''),
  category: z.literal(''),
  subCategory: z.literal(''),
  workCity: z.literal(''),
  workProvince: z.literal(''),
  workType: z.literal(''),
  workYear: z.literal(''),
  degree: z.literal(''),
  publishTime: z.literal(''),
});
const record = z.object({
  id: z.union([z.uuid(), z.string().regex(/^\d+$/u)]),
  type: z.string(),
  name: z.string().trim().min(1),
  company: z.string().trim().min(1),
  companyShortName: z.string().nullish(),
  department: z.string().nullish(),
  province: z.string().nullish(),
  city: z.string().nullish(),
  description: z.string().nullable(),
  dutyCondition: z.string().nullable(),
  degree: z.string().nullish(),
  // 招聘页面的「发布时间」列使用 startTime，endTime 为截止日。
  startTime: z.string().nullish().catch(null),
});
const response = z.object({
  code: z.literal('0000'),
  data: z.object({
    total: z.number().int().nonnegative(),
    jobList: z.array(z.unknown()).max(cmccPageSize),
  }),
});

/** 历史在招职位用数字编号，新职位用 UUID。部分实习职位的工时为全职，性质以招聘类型为准。 */
export function parseCmccRecord(raw: unknown, key: CmccKey): z.infer<typeof record> {
  const row = parsePublic(record, raw);
  if (row.type !== String(cmccPortals[key].type))
    throw new SourceError('parse_changed', 'CMCC recruitment type differs.');
  return row;
}

/** 即使零职位也要核实原页面确实请求了全集团相应渠道。响应有时会多包一层 JSON 字符串。 */
export function parseCmccPage(
  raw: string,
  input: unknown,
  key: CmccKey,
  page: number,
): { total: number; records: z.infer<typeof record>[] } {
  const { data } = parsePublic(z.object({ data: query }), input);
  if (data.pageNo !== page || data.type !== cmccPortals[key].type)
    throw new SourceError('parse_changed', 'CMCC official page or channel differs.');
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
    if (typeof value === 'string') value = JSON.parse(value) as unknown;
  } catch (cause) {
    throw new SourceError('parse_changed', 'CMCC list is not JSON.', { cause });
  }
  const { total, jobList } = parsePublic(response, value).data;
  return { total, records: jobList.map((row) => parseCmccRecord(row, key)) };
}
