import { z } from 'zod';
import { SourceError } from '@jobhunter/recruitment/source-contracts';
import type { BrowserJsonProtocol } from '../../shared/browser/json-protocol.js';
import { parsePublic } from '../../shared/required-json/adapter.js';
import { campusEntry, origin } from './catalog.js';

const filters = z.object({
  regions: z.literal(''),
  subCategories: z.literal(''),
  bgCode: z.literal(''),
  language: z.literal('zh'),
  pageIndex: z.number().int().positive(),
  pageSize: z.number().int().positive(),
});
const school = filters.extend({
  channel: z.literal('campus_group_official_site'),
  recruitType: z.array(z.never()),
  batchIds: z.array(z.never()),
});
const social = filters.extend({
  channel: z.literal('group_official_site'),
  key: z.literal(''),
  categories: z.literal(''),
  socialQrCode: z.literal(''),
});
// 只交付公开职位字段。会话信息和页面追踪标识不进入发现事件。
const published = z.object({
  id: z.number().int().positive(),
  name: z.unknown(),
  batchType: z.string().nullable(),
  batchTypeDesc: z.string().nullable(),
  batchName: z.string().nullable(),
  description: z.unknown(),
  requirement: z.unknown(),
  department: z.unknown(),
  workLocations: z.unknown(),
  publishTime: z.unknown(),
});

/** 「研究型实习生」是人才计划，蚂蚁星 Plan A 则是明确的应届生项目。 */
export function antChannel(row: Record<string, unknown>): 'intern' | 'campus' | 'social' {
  if (row.batchType === 'graduate' && row.batchTypeDesc === '应届生') return 'campus';
  if (
    (row.batchType === 'trainee' && row.batchTypeDesc === '实习生') ||
    (row.batchType === 'talent_plan' &&
      row.batchTypeDesc === '人才计划' &&
      (row.batchName === '研究型实习生' || row.batchName === '蚂蚁集团新加坡实习生招聘'))
  )
    return 'intern';
  if (row.batchType === null && row.batchName === null && row.batchTypeDesc === null)
    return 'social';
  throw new SourceError('parse_changed', 'Ant recruitment batch differs.');
}

/** 使用招聘站发起的匿名会话，后续页只改变页码和已验证的容量。 */
export const antBrowserJson: BrowserJsonProtocol = {
  method: 'POST',
  success: 'validated',
  replay({ body, pageNumber, pageSize }) {
    body.pageIndex = pageNumber;
    if (pageSize !== undefined) body.pageSize = pageSize;
  },
  pagination(body, _query, request) {
    const data =
      request.url === campusEntry ? parsePublic(school, body) : parsePublic(social, body);
    return { currentPage: data.pageIndex, limit: data.pageSize };
  },
  parse(body, pagination) {
    const result = parsePublic(
      z.object({
        success: z.literal(true),
        errorCode: z.literal('success'),
        currentPage: z.literal(pagination.currentPage),
        pageSize: z.literal(pagination.limit),
        totalCount: z.number().int().nonnegative(),
        content: z.array(published),
      }),
      body,
    );
    return { items: result.content, total: result.totalCount };
  },
  detailUrl: (url, id) =>
    origin +
    (url === campusEntry ? '/campus-position' : '/off-campus-position') +
    '?positionId=' +
    id,
};
