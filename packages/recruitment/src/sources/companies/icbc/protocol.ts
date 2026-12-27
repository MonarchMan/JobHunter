import { convert } from 'html-to-text';
import { z } from 'zod';
import { SourceError } from '@jobhunter/recruitment/source-contracts';
import { parsePublic } from '../../shared/required-json/adapter.js';
import { parseChinaPublicationTime } from '../../shared/normalization/publication-time.js';
import type { sections } from './catalog.js';

export const host = 'job.icbc.com.cn';
export const listPath = '/icbc/trmo/post/qryPostList';
export const detailPath = '/icbc/trmo/post/qryPostById';
const envelope = z.object({ retCode: z.literal('0'), data: z.unknown() });
const name = z.string().trim().min(1);
// 官网使用北京时间，部署机时区不能改变报名截止时刻。
const deadline = z
  .string()
  .transform((value) => value.replace(' ', 'T') + '+08:00')
  .pipe(z.iso.datetime({ offset: true }))
  .transform((value) => Date.parse(value));
const summary = z.object({
  postId: z.string().regex(/^\d{20}$/u),
  recruitType: name,
  recruitTypeStr: name,
  publishPostName: name,
  belongsStruName: name,
  publishTime: z.string().nullish().catch(null),
  enterEndTime: deadline,
});
type Summary = z.infer<typeof summary>;

/** 保留原始分页，包括已过期职位；拒绝错页和其他招聘项目。 */
export function parseIcbcList(
  body: unknown,
  section: (typeof sections)[keyof typeof sections],
  page: number,
  pageSize: number,
): { total: number; dataList: Summary[] } {
  return parsePublic(
    z.object({
      page: z.literal(page),
      pageSize: z.literal(pageSize),
      total: z.number().int().nonnegative(),
      dataList: z
        .array(
          summary.extend({
            recruitType: z.literal(section.code),
            recruitTypeStr: z.literal(section.name),
          }),
        )
        .max(pageSize),
    }),
    parsePublic(envelope, body).data,
  );
}

/** 校验同一招聘单位、编号和岗位后，读取官网公开的 Base64 封装的百分号编码 HTML。 */
export function parseIcbcDetail(body: unknown, expected: Summary): Record<string, unknown> {
  const row = parsePublic(
    summary.extend({
      postId: z.literal(expected.postId),
      recruitType: z.literal(expected.recruitType),
      recruitTypeStr: z.literal(expected.recruitTypeStr),
      publishPostName: z.literal(expected.publishPostName),
      belongsStruName: z.literal(expected.belongsStruName),
      placeStr: z.string(),
      postDepict: z.base64().min(1),
    }),
    parsePublic(envelope, body).data,
  );
  let html: string;
  try {
    html = decodeURIComponent(Buffer.from(row.postDepict, 'base64').toString('utf8'));
  } catch {
    throw new SourceError('parse_changed', 'ICBC job description encoding changed.');
  }
  return {
    id: row.postId,
    title: row.publishPostName,
    // 报名起止及最后修改独立于首次发布，只采用已核对职位编号的官网发布时间。
    publishedAt:
      parseChinaPublicationTime(row.publishTime) ?? parseChinaPublicationTime(expected.publishTime),
    jobFamily: row.publishPostName,
    department: row.belongsStruName,
    description: convert(html, { wordwrap: false }).trim(),
    workLocations: row.placeStr
      .split(/[,，、;；]/u)
      .map((place) => place.trim().replace(/^中国-/u, ''))
      .filter(Boolean),
  };
}
