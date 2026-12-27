import { z } from 'zod';
import { SourceError } from '@jobhunter/recruitment/source-contracts';
import type { SourceChannel } from '../../catalog/types.js';
import { parseChinaPublicationTime } from '../../shared/normalization/publication-time.js';
import { classification, host, listPath, scopeIds, sections } from './catalog.js';

export const pageSize = 15;
const origin = 'https://' + host;
const share = z.string().regex(/^\/job-detail\/[a-zA-Z0-9]+$/u);
const identity = z.object({ share });
const record = identity.extend({
  title: z.string().trim().min(1),
  kind: z.string(),
  family: z.string(),
  cities: z.array(z.string()),
  date: z.string(),
  description: z.string().trim().min(1),
  apply: z.string(),
});

/** 页面选择器的输出仅保留本轮范围、翻页证据和主列表，不采集侧栏镜像。 */
export interface EspressifPage {
  readonly filters: [string, string][] | null;
  readonly records: z.infer<typeof record>[];
  readonly total: number | null;
  readonly empty: boolean;
  readonly current: number | null;
  readonly next: string | null;
  readonly last: string | null;
  readonly challenge: boolean;
}

/** 短码大小写属于官网身份，中文详情使用官网发布的语言路径。 */
export function identifyJob(value: unknown): { externalJobId: string; sourceUrl: string } | null {
  const result = identity.safeParse(value);
  if (!result.success) return null;
  const path = result.data.share;
  return {
    externalJobId: path.slice('/job-detail/'.length),
    sourceUrl: origin + '/zh-hans' + path,
  };
}

/** 发布日只有日历精度，按国内官网所在时区取当天零点。 */
export function publicationDate(date: string): number | null {
  const parts = /^(\d{4})\s*年\s*(\d{2})\s*月\s*(\d{2})\s*日$/u.exec(date);
  return parts ? parseChinaPublicationTime(parts.slice(1).join('-')) : null;
}

/** 投递按钮必须归属当前职位和官网分区。只保留官网表单明示的公开路由参数。 */
export function parseJob(value: unknown, channel: SourceChannel): z.infer<typeof record> {
  const row = record.parse(value);
  const url = URL.parse(row.apply);
  if (
    !Object.hasOwn(sections[channel], row.kind) ||
    url?.origin !== origin ||
    url.username ||
    url.password ||
    url.hash ||
    url.pathname !== listPath + '/job-apply/'
  )
    throw new SourceError('parse_changed', '乐鑫职位投递入口不属于官方招聘页面。');
  const params = url.searchParams;
  if (
    params.get('name')?.trim() !== row.title ||
    params.get('classification') !== sections[channel][row.kind] ||
    !/^[\w.+-]+@espressif\.com$/iu.test(params.get('emailto') ?? '') ||
    params.get('type') !== (channel === 'social' ? null : 'school') ||
    [...params.keys()].some(
      (key) =>
        !['name', 'emailto', 'classification', 'type'].includes(key) ||
        params.getAll(key).length !== 1,
    )
  )
    throw new SourceError('parse_changed', '乐鑫职位与官网投递入口不一致。');
  return row;
}

/** 官网表单的分类键为 []，导航链接带序号。仅接受完整组合，不跟随附带城市或职能的地址。 */
export function matchesScope(channel: SourceChannel, entries: [string, string][]): boolean {
  const ids: string[] = [];
  for (const [key, value] of entries) {
    if (key === classification + '[]' || /^field_job_classification_tid\[\d+\]$/u.test(key)) {
      ids.push(value);
    } else if (value && !(key.startsWith('field_') && value === 'All')) return false;
  }
  const expected = scopeIds(channel);
  return expected.length === ids.length && expected.every((id) => ids.includes(id));
}

/** 只允许当前渠道连续页码的同源导航；官网总数不能证明翻页完整。 */
export function checkListUrl(address: string, channel: SourceChannel, number: number): void {
  const url = URL.parse(address);
  if (
    url?.origin !== origin ||
    url.username ||
    url.password ||
    url.hash ||
    url.pathname !== listPath
  )
    throw new SourceError('access_blocked', '乐鑫列表离开官方招聘页面。');
  const query = url.searchParams;
  if (
    (query.get('page') ?? '0') !== String(number - 1) ||
    [...query.keys()].some(
      (key) =>
        (key !== 'title' &&
          key !== 'page' &&
          !/^field_job_classification_tid\[\d+\]$/u.test(key)) ||
        query.getAll(key).length > 1,
    ) ||
    !matchesScope(
      channel,
      [...query].filter(([key]) => key !== 'page'),
    )
  )
    throw new SourceError('parse_changed', '乐鑫列表分页或招聘项目不一致。');
}
