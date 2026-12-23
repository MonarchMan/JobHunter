import { z } from 'zod';
import { officialSyncPageSize } from '../../catalog/official-page-size.js';
import { convert } from 'html-to-text';
import { SourceError, type SourceRequestContext } from '@jobhunter/recruitment/source-contracts';
import {
  createRequiredJsonAdapter,
  parsePublic,
  type RequiredJsonConfig,
} from '../../shared/required-json/adapter.js';

const socialHost = 'job.hikrobotics.com';
const campusHost = 'campushr.hikvision.com';
const companyId = '581c0c7064c04f2cb02aae8ede1881d1';
const idSchema = z.string().regex(/^[a-f\d]{32}$/i);

/** 官网两个系统均显式校验业务成功，不把错误响应或登录页面视为空列表。 */
async function request(
  context: SourceRequestContext<RequiredJsonConfig>,
  key: string,
  host: string,
  path: string,
  body?: Record<string, string | number>,
  form = false,
): Promise<unknown> {
  const response = await context.http.request({
    sourceKey: key,
    requestId: context.requestId,
    signal: context.signal,
    timeoutMs: context.timeoutMs,
    url: `https://${host}${path}`,
    allowedHosts: [host],
    responseType: 'json',
    method: body ? 'POST' : 'GET',
    ...(body
      ? {
          headers: {
            'content-type': form
              ? 'application/x-www-form-urlencoded; charset=UTF-8'
              : 'application/json',
          },
          body: form
            ? new URLSearchParams(
                Object.fromEntries(Object.entries(body).map(([k, v]) => [k, String(v)])),
              ).toString()
            : JSON.stringify(body),
        }
      : {}),
  });
  return parsePublic(
    z.object({ status: z.literal(200), success: z.literal(true), data: z.unknown() }),
    response.body,
  ).data;
}

/** 正文只组合实际存在的章节，官网空正文必须作为详情失败报告。 */
function description(duty: string, requirement: string): string {
  const a = convert(duty, { wordwrap: false }).trim();
  const b = convert(requirement, { wordwrap: false }).trim();
  if (!a && !b) throw new SourceError('parse_changed', 'Hikrobot official body is missing.');
  return [a && `岗位职责\n${a}`, b && `任职要求\n${b}`].filter(Boolean).join('\n\n');
}

/** 机器人独立社招门户包含社招和实习，按官网工作性质筛选；实习为独立 required 来源。 */
export function createHikrobotSocialAdapter(
  channel: 'social' | 'intern',
): ReturnType<typeof createRequiredJsonAdapter> {
  const key = channel === 'social' ? 'hikrobot.social' : 'hikrobot.intern.social';
  const category = channel === 'social' ? 'social' : 'internship';
  const detailUrl = (id: string): string => `https://${socialHost}/society/position?postId=${id}`;
  const adapter = createRequiredJsonAdapter({
    company: { slug: 'hikrobot', name: '海康机器人' },
    channel,
    hosts: [socialHost],
    entryUrl: `https://${socialHost}/society/index?recruitType=${channel === 'social' ? '1' : '3'}`,
    pageSize: officialSyncPageSize,
    detailUrl,
    async readPage(context, page, pageSize, categoryIds) {
      const data = parsePublic(
        z.object({
          pageNum: z.literal(page),
          pageSize: z.literal(pageSize),
          hasNextPage: z.boolean(),
          isLastPage: z.boolean(),
          total: z.number().int().nonnegative(),
          list: z.array(
            z.object({ postSecureId: idSchema, positionType: z.string().nullish().catch(null) }),
          ),
        }),
        await request(
          context,
          key,
          socialHost,
          '/api/ats/official/officialPostPosition/getPostInfoForSys',
          {
            pageNum: page,
            pageSize,
            companyId,
            recruitType: channel === 'social' ? '1' : '3',
            ...(categoryIds?.length ? { positionTypes: categoryIds.join(',') } : {}),
          },
        ),
      );
      // 越过末页时官网会重复返回最后一页，满页也要按官网的明确结束标识停下。
      if (data.list.length && data.hasNextPage === data.isLastPage)
        throw new SourceError('parse_changed', 'Hikrobot pagination flags disagree.');
      return {
        total: data.total,
        hasNext: data.hasNextPage,
        records: data.list.map((row) => ({
          id: row.postSecureId,
          category,
          ...(row.positionType ? { direction: row.positionType } : {}),
        })),
      };
    },
    async readDetail(context, id) {
      const row = parsePublic(
        z.object({
          ad: z.object({
            adIdStr: idSchema,
            postName: z.string().min(1),
            postDesc: z.string(),
            qualifications: z.string(),
            locationDesc: z.string(),
            positionType: z.string().nullish(),
            workingYears: z.string().nullish(),
          }),
        }),
        await request(
          context,
          key,
          socialHost,
          `/api/ats/official/officialPostPosition/findAdDetailInfo?adIdStr=${id}&companyId=${companyId}`,
        ),
      ).ad;
      return {
        externalJobId: row.adIdStr,
        title: row.postName,
        description: description(row.postDesc, row.qualifications),
        detailUrl: detailUrl(row.adIdStr),
        locations: row.locationDesc.split(/[,，、/]/),
        recruitmentCategory: category,
        taxonomyText:
          row.positionType === '研发' ? row.postName : (row.positionType ?? row.postName),
        experienceText: row.workingYears ?? null,
        provenance: {
          description: '$.ad.postDesc + $.ad.qualifications',
          recruitmentCategory: 'official recruitType filter',
        },
      };
    },
  });
  const summary = z.object({ direction: z.string().trim().min(1) });
  return {
    ...adapter,
    categoryId: (raw) => summary.safeParse(raw).data?.direction ?? null,
    metadata: {
      ...adapter.metadata,
      key,
      recruitmentType: channel === 'intern' ? ('mixed' as const) : ('social' as const),
    },
  };
}

const campusRow = z.object({
  id: idSchema,
  batchId: idSchema,
  postAdName: z.string().min(1),
  postContent: z
    .string()
    .nullable()
    .transform((value) => value ?? ''),
  postRequire: z
    .string()
    .nullable()
    .transform((value) => value ?? ''),
  jobNature: z.string(),
  workPlace: z
    .string()
    .nullable()
    .transform((value) => value ?? ''),
  adNeedDept: z.string().nullish(),
  mergeType: z.number().int(),
  mergeRootId: z.string().nullish(),
  postAdSn: z.string().nullish(),
});

/** 集团校园门户只接机器人投递意向；合并岗位详情仅保留仍开放的机器人分支。 */
export function createHikrobotCampusAdapter(
  channel: 'campus' | 'intern',
): ReturnType<typeof createRequiredJsonAdapter> {
  const key = `hikrobot.${channel}`;
  const category = channel === 'campus' ? 'campus' : 'internship';
  const nature = channel === 'campus' ? '校招应届生' : '校招实习生';
  const detailUrl = (id: string): string => `https://${campusHost}/JobDetails.html?id=${id}`;
  return createRequiredJsonAdapter({
    company: { slug: 'hikrobot', name: '海康机器人' },
    channel,
    hosts: [campusHost],
    pageSize: officialSyncPageSize,
    entryUrl: `https://${campusHost}/school`,
    detailUrl,
    async readPage(context, page, pageSize) {
      const data = parsePublic(
        z.object({ total: z.number().int().nonnegative(), list: z.array(campusRow) }),
        await request(
          context,
          key,
          campusHost,
          '/api/search/crsPositionSearch/getPositionByQuery',
          {
            batchId: '',
            postAdSnList: '',
            interviewMethodList: '',
            keyWord: '',
            jobNature: channel === 'campus' ? '应届生' : '实习生',
            pageNum: page,
            pageSize,
            adNeedDept: '海康机器人',
          },
          true,
        ),
      );
      if (
        data.list.some(
          (row) => row.jobNature !== nature || !row.adNeedDept?.split(' ').includes('海康机器人'),
        )
      )
        throw new SourceError('parse_changed', 'Hikrobot campus scope or category differs.');
      return { total: data.total, records: data.list.map((row) => ({ id: row.id, category })) };
    },
    async readDetail(context, id) {
      const parent = parsePublic(
        campusRow,
        await request(context, key, campusHost, `/api/userfacade/crsPublishPost/findId?id=${id}`),
      );
      if (parent.id !== id || parent.jobNature !== nature)
        throw new SourceError('parse_changed', 'Hikrobot campus detail identity differs.');
      const rows =
        parent.mergeType === 2
          ? parsePublic(
              z.array(campusRow),
              await request(
                context,
                key,
                campusHost,
                `/api/userfacade/crsPublishPost/findIdMerge?id=${id}`,
              ),
            )
          : [parent];
      if (rows.some((row) => row.jobNature !== nature || (row.id !== id && row.mergeRootId !== id)))
        throw new SourceError('parse_changed', 'Hikrobot merged detail identity differs.');
      // adNeedDept 的“已关闭”后缀不等于开放意向；其他集团公司分支不得混入机器人正文。
      const selected = rows.filter((row) => row.adNeedDept?.split('#').includes('海康机器人'));
      if (parent.mergeType !== 2) {
        const departments = parsePublic(
          z.array(z.object({ needDeptName: z.string() })),
          await request(
            context,
            key,
            campusHost,
            `/api/userfacade/crsPublishPost/findAdDeptsByPosition?positionId=${id}`,
          ),
        );
        if (
          departments.some((department) => department.needDeptName === '海康机器人') &&
          !selected.length
        )
          selected.push(parent);
      }
      if (!selected.length)
        throw new SourceError(
          'parse_changed',
          'Hikrobot campus detail has no open robotics branch.',
        );
      return {
        externalJobId: id,
        title: parent.postAdName,
        description: selected
          .map((row) => `${row.workPlace}\n${description(row.postContent, row.postRequire)}`)
          .join('\n\n'),
        locations: [...new Set(selected.flatMap((row) => row.workPlace.split('/')))],
        recruitmentCategory: category,
        detailUrl: `${detailUrl(id)}&type=${String(parent.mergeType)}&batchId=${parent.batchId}`,
        department: '海康机器人',
        taxonomyText: parent.postAdName,
        provenance: {
          description: 'official robotics branches: $.postContent + $.postRequire',
          recruitmentCategory: '$.jobNature',
          department: '$.adNeedDept',
        },
      };
    },
  });
}
