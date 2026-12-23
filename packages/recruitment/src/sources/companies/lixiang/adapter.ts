import { z } from 'zod';
import { officialSyncPageSize } from '../../catalog/official-page-size.js';
import { convert } from 'html-to-text';
import type { SourceChannel } from '../../catalog/types.js';
import type { JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import type { InlineJobFields } from '../../shared/paged-json/adapter.js';
import {
  createRequiredJsonAdapter,
  parsePublic,
  publicData,
  type RequiredJsonConfig,
} from '../../shared/required-json/adapter.js';
import { SourceError, type SourceRequestContext } from '@jobhunter/recruitment/source-contracts';

const api = 'https://api-web.lixiang.com/osd-hr-recruitment-website/v1/recruit';
const classificationSchema = z.object({ direction: z.string().trim().min(1) });
const rowSchema = z.object({
  id: z.number().int().positive(),
  title: z.string().min(1),
  hire_mode: z.union([z.literal(1), z.literal(2)]),
  job_mode: z.enum(['101', '102', '201', '202', '301']),
  location_title: z.string(),
  department_title: z.string().nullish(),
  second_job_function_title: z.string().nullish(),
});
/** 类型编码是官网字段，不使用职位标题推断。 */
function category(row: z.infer<typeof rowSchema>): 'internship' | 'campus' | 'social' {
  // 官网详情的 job_mode_name 将 202 与 301 均标为实习，不能按社招入口归为正式社招。
  return row.job_mode === '202' || row.job_mode === '301'
    ? ('internship' as const)
    : row.hire_mode === 1
      ? ('social' as const)
      : ('campus' as const);
}
/** 理想公开接口不需要用户账号；固定 API 主机并通过宿主 HTTP 限流。 */
async function request(
  sourceKey: string,
  context: SourceRequestContext<RequiredJsonConfig>,
  path: string,
): Promise<unknown> {
  return publicData(
    (
      await context.http.request({
        sourceKey,
        requestId: context.requestId,
        url: `${api}/${path}`,
        allowedHosts: ['api-web.lixiang.com'],
        signal: context.signal,
        method: 'GET',
        responseType: 'json',
        timeoutMs: context.timeoutMs,
      })
    ).body,
  );
}
/** 原有三渠道保持来源身份；校园实习和校招共用校园列表。 */
export function createLixiangAdapter(
  channel: SourceChannel,
): JobSourceAdapter<RequiredJsonConfig, InlineJobFields> {
  return createPortalAdapter(
    channel,
    channel === 'social' ? 'social' : 'school',
    `lixiang.${channel}`,
  );
}

/** 社会门户实习是独立物理来源，不与正式社招或校园来源共享扫描身份。 */
export function createLixiangSocialInternAdapter(): JobSourceAdapter<
  RequiredJsonConfig,
  InlineJobFields
> {
  return createPortalAdapter('intern', 'social', 'lixiang.intern.social');
}

/** 门户决定列表入口，渠道决定记录筛选；详情必须保留职责和要求。 */
function createPortalAdapter(
  channel: SourceChannel,
  portal: 'school' | 'social',
  key: string,
): JobSourceAdapter<RequiredJsonConfig, InlineJobFields> {
  const read = request.bind(null, key);
  const detailUrl = (id: string): string =>
    `https://www.lixiang.com/employ/detail/${encodeURIComponent(id)}.html`;
  const adapter = createRequiredJsonAdapter({
    company: { slug: 'lixiang', name: '理想' },
    channel,
    entryUrl: `https://www.lixiang.com/employ/${portal === 'social' ? 'social' : 'campus'}/list.html`,
    hosts: ['www.lixiang.com', 'api-web.lixiang.com'],
    pageSize: officialSyncPageSize,
    detailUrl,
    async resolveCategories(context, keys) {
      // 官网将一级直挂和二级职位都放在 second_job_function_title，同名节点取并集。
      const tree = z
        .object({
          list: z.array(
            z.object({
              id: z.number().int().positive(),
              title: z.string(),
              list: z.array(z.object({ id: z.number().int().positive(), title: z.string() })),
            }),
          ),
        })
        .safeParse(await read(context, 'school/job/function'));
      if (!tree.success) return [];
      const nodes = tree.data.list.flatMap((parent) => [parent, ...parent.list]);
      if (!keys.every((name) => nodes.some((node) => node.title === name))) return [];
      return nodes.filter((node) => keys.includes(node.title)).map((node) => String(node.id));
    },
    async readPage(context, page, pageSize, ids) {
      const filter = ids?.length ? `&job_function_ids=${encodeURIComponent(ids.join(','))}` : '';
      const data = parsePublic(
        z.object({
          items: z.array(rowSchema),
          total_count: z.number().int().nonnegative(),
          page: z.number().int(),
          page_size: z.literal(pageSize),
        }),
        await read(
          context,
          `${portal}/job-page?page=${String(page)}&page_size=${String(pageSize)}${filter}`,
        ),
      );
      if (data.page !== page)
        throw new SourceError('parse_changed', 'Li Auto response page differs.');
      return {
        total: data.total_count,
        records: data.items.map((r) => ({
          id: String(r.id),
          category: category(r),
          // 列表可能缺少详情中的部门，仅用职能作映射键，不据此跳过详情。
          ...(portal === 'school' && r.second_job_function_title
            ? { direction: r.second_job_function_title }
            : {}),
        })),
      };
    },
    async readDetail(context, id) {
      const r = parsePublic(
        rowSchema.extend({
          description: z.string(),
          requirements: z.string(),
        }),
        await read(context, `job/detail?job_id=${encodeURIComponent(id)}`),
      );
      const description = convert(r.description, { wordwrap: false }).trim();
      const requirement = convert(r.requirements, { wordwrap: false }).trim();
      if (!description && !requirement)
        throw new SourceError('parse_changed', 'Li Auto full text is missing.');
      return {
        externalJobId: String(r.id),
        title: r.title,
        // 官网允许正文合并在一个字段；只保留实际存在的段落，不生成空的章节。
        description: [
          description && `工作职责\n${description}`,
          requirement && `任职要求\n${requirement}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        detailUrl: detailUrl(String(r.id)),
        recruitmentCategory: category(r),
        locations: r.location_title.split(/[、,，]/),
        department: r.department_title ?? null,
        taxonomyText: r.second_job_function_title ?? r.title,
        provenance: {
          description: '$.description + $.requirements',
          recruitmentCategory: '$.hire_mode + $.job_mode',
        },
      };
    },
  });
  return {
    ...adapter,
    ...(portal === 'school'
      ? {
          categoryId: (raw: unknown) => classificationSchema.safeParse(raw).data?.direction ?? null,
        }
      : {}),
    metadata: {
      ...adapter.metadata,
      key,
      recruitmentType:
        channel === 'intern' && portal === 'social' ? 'mixed' : adapter.metadata.recruitmentType,
    },
  };
}
