import CryptoJS from 'crypto-js';
import { z } from 'zod';
import { officialSyncPageSize } from '../../catalog/official-page-size.js';
import { SourceError, type SourceRequestContext } from '@jobhunter/recruitment/source-contracts';
import type { SourceChannel } from '../../catalog/types.js';
import type { JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import type { InlineJobFields } from '../../shared/paged-json/adapter.js';
import {
  createRequiredJsonAdapter,
  parsePublic,
  publicData,
  type RequiredJsonConfig,
} from '../../shared/required-json/adapter.js';

const api = 'https://job.byd.com/portal/api/portal-api';
const idSchema = z.string().regex(/^\d+$/);
const socialRow = z.object({
  id: idSchema,
  positionTypeId: idSchema.nullish().catch(null),
  positionName: z.string().min(1),
  city: z.string().nullish(),
  orgName: z.string().nullish(),
});
const schoolRow = z.object({
  id: idSchema,
  jobName: z.string().min(1),
  campusNature: z.enum(['008501', '008502']),
  workPlace: z.string(),
  jobType: z.string(),
});
/** 这是官网公开路由的序列化规则，不是认证密钥或接口签名；生成与“分享职位”一致的深链。 */
export function bydDetailUrl(channel: SourceChannel, id: string): string {
  parsePublic(idSchema, id);
  const query = `id=${id}${channel === 'social' ? '' : '&abroad=&degree='}`;
  const encoded = CryptoJS.AES.encrypt(query, CryptoJS.enc.Utf8.parse('ehrPortalKey'), {
    mode: CryptoJS.mode.ECB,
    padding: CryptoJS.pad.Pkcs7,
  }).toString();
  return `https://job.byd.com/portal/pc/#/${channel === 'social' ? 'social/socialPositionDetails' : 'school/schoolPositionDetail'}?${encoded}`;
}
/** 公开招聘接口仅发送查询参数，不使用用户登录态。 */
async function request(
  channel: SourceChannel,
  context: SourceRequestContext<RequiredJsonConfig>,
  path: string,
  body?: unknown,
): Promise<unknown> {
  return (
    await context.http.request({
      sourceKey: `byd.${channel}`,
      requestId: context.requestId,
      url: `${api}/${path}`,
      allowedHosts: ['job.byd.com'],
      signal: context.signal,
      method: body === undefined ? 'GET' : 'POST',
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      responseType: 'json',
      timeoutMs: context.timeoutMs,
    })
  ).body;
}
/** 比亚迪社招与校园使用不同协议；校园届次每次同步由官方入口配置发现，不硬编码年份。 */
export function createBydAdapter(
  channel: SourceChannel,
): JobSourceAdapter<RequiredJsonConfig, InlineJobFields> {
  const read = request.bind(null, channel);
  const nature = channel === 'intern' ? '008502' : '008501';
  const category = channel === 'intern' ? 'internship' : channel;
  const batches = new WeakMap<SourceRequestContext<RequiredJsonConfig>, string>();
  const adapter = createRequiredJsonAdapter({
    company: { slug: 'byd', name: '比亚迪' },
    channel,
    entryUrl: `https://job.byd.com/portal/pc/#/${channel === 'social' ? 'social/socialMainPageSocial' : 'school/home'}`,
    hosts: ['job.byd.com'],
    pageSize: officialSyncPageSize,
    detailUrl: (id) => bydDetailUrl(channel, id),
    async readPage(context, page, pageSize, categoryIds) {
      if (channel === 'social') {
        const data = parsePublic(
          z.object({ total: z.number().int().nonnegative(), data: z.array(socialRow) }),
          publicData(
            await read(context, 'position/queryList', {
              positionTypeArr: categoryIds ?? [],
              positionProvinceArr: [],
              positionCityArr: [],
              positionOrgArr: [],
              vagueCondition: '',
              searchType: 1,
              zpType: '00251',
              // 官网名为 pageNum，实际语义是从零开始的记录偏移量。
              pageNum: (page - 1) * pageSize,
              pageSize,
            }),
          ),
        );
        return {
          total: data.total,
          records: data.data.map((r) => ({
            id: r.id,
            category: 'social' as const,
            ...(r.positionTypeId ? { direction: r.positionTypeId } : {}),
          })),
        };
      }
      // 1、同步开始时读取当前官方届次；2、列表保持本轮同一届次；3、页回显必须匹配。
      if (page === 1 || !batches.has(context)) {
        const configs = parsePublic(
          z.array(
            z.object({
              batch: z.string().regex(/^\d{4}$/),
              campusNature: z.string(),
              status: z.string(),
            }),
          ),
          publicData(await read(context, 'postEntryConfig/list')),
        );
        const values = [
          ...new Set(
            configs
              .filter((c) => c.campusNature === nature && c.status === '00111')
              .map((c) => c.batch),
          ),
        ];
        if (values.length !== 1 || !values[0])
          throw new SourceError('parse_changed', 'BYD current campus batch is ambiguous.');
        batches.set(context, values[0]);
      }
      const result = await read(context, 'schoolPortal/queryPositionList', {
        topicCode: '',
        batch: batches.get(context),
        campusNature: nature,
        abroad: '',
        degree: '',
        jobType: categoryIds ?? [],
        researchDirection: [],
        workPlace: [],
        keywords: '',
        pageSize,
        pageIndex: page,
      });
      const records = parsePublic(z.array(schoolRow), publicData(result));
      const envelope = parsePublic(
        z.object({
          page: z.object({
            pageIndex: z.number().int(),
            pageSize: z.literal(pageSize),
            totalCount: z.number().int().nonnegative(),
          }),
        }),
        result,
      );
      if (envelope.page.pageIndex !== page || records.some((r) => r.campusNature !== nature))
        throw new SourceError('parse_changed', 'BYD page or recruitment nature differs.');
      return {
        total: envelope.page.totalCount,
        records: records.map((r) => ({
          id: r.id,
          category,
          direction: r.jobType,
        })),
      };
    },
    async readDetail(context, id) {
      if (channel === 'social') {
        const r = parsePublic(
          socialRow.extend({
            tagDetailList: z
              .array(z.object({ name: z.string(), detail: z.string().trim().min(1) }))
              .min(2),
          }),
          publicData(await read(context, 'position/queryDetail', { id, pageSize: 4 })),
        );
        if (
          !r.tagDetailList.some((t) => t.name === '工作职责') ||
          !r.tagDetailList.some((t) => t.name === '任职要求')
        )
          throw new SourceError('parse_changed', 'BYD required sections missing.');
        return {
          externalJobId: r.id,
          title: r.positionName,
          description: r.tagDetailList.map((v) => `${v.name}\n${v.detail}`).join('\n\n'),
          detailUrl: bydDetailUrl(channel, r.id),
          recruitmentCategory: 'social' as const,
          locations: r.city ? [r.city] : [],
          department: r.orgName ?? null,
        };
      }
      const r = parsePublic(
        schoolRow.extend({
          positionInfoList: z
            .array(
              z.object({
                division: z.string(),
                researchDirection: z.string(),
                workPlace: z.string(),
                jobDuty: z.string().trim().min(1),
                jobRequirements: z.string().trim().min(1),
              }),
            )
            .min(1),
        }),
        publicData(
          await read(
            context,
            `schoolPortal/queryPosition?id=${encodeURIComponent(id)}&abroad=&degree=`,
          ),
        ),
      );
      // 同一公开职位含多个方向，完整保留各方向正文，不静默只取第一项。
      return {
        externalJobId: r.id,
        title: r.jobName,
        description: r.positionInfoList
          .map(
            (v) =>
              `方向：${v.researchDirection}\n部门：${v.division}\n地点：${v.workPlace}\n工作职责\n${v.jobDuty}\n\n任职要求\n${v.jobRequirements}`,
          )
          .join('\n\n'),
        detailUrl: bydDetailUrl(channel, r.id),
        recruitmentCategory:
          r.campusNature === '008502' ? ('internship' as const) : ('campus' as const),
        locations: r.workPlace.split(/[、,，]/),
        taxonomyText: r.jobType,
      };
    },
  });
  const summary = z.object({ direction: z.string().trim().min(1) });
  return {
    ...adapter,
    categoryId(raw) {
      const direction = summary.safeParse(raw).data?.direction;
      if (!direction) return null;
      // 社招编号保留前导零。校园的多个方向用半角逗号分隔，官网按任一命中。
      return channel === 'social' ? direction : direction.split(',').map((item) => item.trim());
    },
  };
}
