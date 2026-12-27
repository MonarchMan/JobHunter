import { convert } from 'html-to-text';
import { officialSyncPageSize } from '../../catalog/official-page-size.js';
import { z } from 'zod';
import type { SourceChannel } from '../../catalog/types.js';
import type { DayeeSite } from '../../catalog/definitions/dayee.js';
import type { JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import type { InlineJobFields } from '../paged-json/adapter.js';
import { isPlaceholderAtsBody } from '../normalization/ats-job-body.js';
import {
  canonicalizeJobTaxonomy,
  normalizeJobTaxonomy,
  canonicalJobFamilies,
} from '../normalization/job-taxonomy.js';
import { SourceError, type SourceRequestContext } from '@jobhunter/recruitment/source-contracts';
import {
  createRequiredJsonAdapter,
  parsePublic,
  type RequiredJsonConfig,
} from '../required-json/adapter.js';

const direction = z.string().regex(/^0(?:\/\d+)+$/);
const summary = z.object({
  direction: direction.optional(),
  family: z.enum(canonicalJobFamilies).optional(),
});
const listedEmployer = z.object({
  id: z.string().min(1),
  company: z.string().trim().min(1),
  orgCode: direction,
});

const rowSchema = z.object({
  postType: direction.nullish().catch(null),
  postId: z.string().regex(/^[a-f0-9]+$/),
  postName: z.string().min(1),
  recruitType: z.number().int(),
  // 官网允许未发布工作地，交由统一地域筛选处理，不能中断整页发现。
  workPlaceList: z.array(z.object({ name: z.string() })).nullish(),
  workPlaceStr: z.string().nullish(),
  company: z.string(),
  orgCode: z.string().nullish(),
  department: z.string().nullish(),
  postTypeName: z.string().nullish(),
  education: z.string().nullish(),
  educationStr: z.string().nullish(),
});
/** 大易公开接口采用 form body；业务状态失败不能作为空列表。 */
async function request(
  key: string,
  host: string,
  context: SourceRequestContext<RequiredJsonConfig>,
  suite: string,
  operation: string,
  body: Record<string, string>,
): Promise<unknown> {
  const result = (
    await context.http.request({
      sourceKey: key,
      requestId: context.requestId,
      url: `https://${host}/wecruit/positionInfo/${operation}/${suite}?iSaJAx=isAjax&request_locale=zh_CN`,
      allowedHosts: [host],
      signal: context.signal,
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body).toString(),
      responseType: 'json',
      timeoutMs: context.timeoutMs,
    })
  ).body;
  const envelope = parsePublic(
    z.object({ state: z.string(), type: z.string(), data: z.unknown() }),
    result,
  );
  if (envelope.state !== '200' || envelope.type !== 'success')
    throw new SourceError('parse_changed', 'Dayee public request failed.');
  return envelope.data;
}
/** 按官网套件和真实类别读取列表与详情；受限组织的两层响应均核实发布主体。 */
export function createDayeeAdapter(
  company: { slug: string; name: string },
  channel: SourceChannel,
  site: DayeeSite,
  key = `${company.slug}.${channel}`,
  checkPlaceholderBody = false,
): JobSourceAdapter<RequiredJsonConfig, InlineJobFields> {
  const entry = new URL(site.entryUrl);
  const suite = entry.pathname.split('/')[1];
  if (!suite || !/^SU[a-f0-9]+$/.test(suite)) throw new TypeError('Invalid Dayee suite URL.');
  const read = request.bind(null, key, entry.hostname);
  const category = channel === 'intern' ? 'internship' : channel;
  const detailUrl = (id: string): string =>
    `${entry.origin}/${suite}/pb/posDetail.html?postId=${encodeURIComponent(id)}&postType=${site.postType}`;
  const belongs = (row: z.infer<typeof rowSchema>): boolean => {
    if (row.recruitType !== site.type) return false;
    const employer = site.employer;
    if (!employer) return true;
    // 官网「所属机构」筛选包含该公司多级子节点。仅对明确验证了组织树的租户启用。
    if (employer.includeDescendants)
      return (
        (row.orgCode === employer.orgCode && row.company === employer.name) ||
        row.orgCode?.startsWith(`${employer.orgCode}/`) === true
      );
    return row.company === employer.name;
  };
  const adapter = createRequiredJsonAdapter({
    company,
    key,
    channel,
    entryUrl: site.entryUrl,
    hosts: [entry.hostname],
    // 首次请求目标容量，后续按租户实际回显的容量翻页。
    pageSize: officialSyncPageSize,
    allowEmptyList: true,
    detailUrl,
    async readPage(context, page, pageSize, ids) {
      const data = parsePublic(
        z.object({
          pageForm: z.object({
            pageData: z.array(rowSchema),
            dataCount: z.number().int().nonnegative(),
            currentPage: z.number().int(),
            pageSize: z.number().int().nonnegative(),
          }),
        }),
        await read(context, suite, 'listPosition', {
          isFrompb: 'true',
          recruitType: String(site.type),
          pageSize: String(pageSize),
          currentPage: String(page),
          ...(site.direction && ids?.length ? { postTypeCode: ids.join(',') } : {}),
          ...(site.employer ? { orgCode: site.employer.orgCode } : {}),
        }),
      );
      // 大易空列表的页码和容量均为零；保留官网总数用于诊断，按实际职位数组确认空态。
      if (
        data.pageForm.currentPage === 0 &&
        data.pageForm.pageSize === 0 &&
        data.pageForm.pageData.length === 0 &&
        page === 1
      )
        return { total: data.pageForm.dataCount, pageSize, records: [] };
      if (
        data.pageForm.currentPage !== page ||
        data.pageForm.pageSize < 1 ||
        data.pageForm.pageData.some((r) => !belongs(r))
      )
        throw new SourceError('parse_changed', 'Dayee list page, employer or channel differs.');
      return {
        total: data.pageForm.dataCount,
        pageSize: data.pageForm.pageSize,
        records: data.pageForm.pageData.map((r) => ({
          id: r.postId,
          category,
          ...(r.orgCode ? { company: r.company, orgCode: r.orgCode } : {}),
          ...(r.postType && site.direction ? { direction: r.postType } : {}),
          ...(r.postTypeName && site.summaryFamily
            ? {
                family: canonicalizeJobTaxonomy({
                  title: r.postName,
                  department: [r.company, r.department].filter(Boolean).join(' / '),
                  ...normalizeJobTaxonomy(r.postTypeName),
                }).jobFamily,
              }
            : {}),
        })),
      };
    },
    async readDetail(context, id, raw) {
      const detail = parsePublic(
        rowSchema.extend({
          company: z.string().optional(),
          workContent: z.string().trim().nullish(),
          serviceCondition: z.string().trim().nullish(),
        }),
        await read(context, suite, 'listPositionDetail', { postId: id }),
      );
      // 华泰详情只回传组织编码。职位、组织路径和招聘类别全部匹配时才可沿用列表名称。
      const listed = detail.company === undefined ? parsePublic(listedEmployer, raw) : undefined;
      if (listed && (id !== listed.id || id !== detail.postId || listed.orgCode !== detail.orgCode))
        throw new SourceError('parse_changed', 'Dayee listed employer differs from detail.');
      const r = { ...detail, company: detail.company ?? listed?.company ?? '' };
      if (!belongs(r))
        throw new SourceError('parse_changed', 'Dayee detail employer or channel differs.');
      // 部分招聘主体将职责与要求合填在一个字段，仍要求至少有一段官网正文。
      // 已验收的新能源来源保留官网字段原文；既有半导体、汽车来源继续使用纯文本。
      const bodyText = (value: string | null | undefined): string =>
        checkPlaceholderBody ? (value ?? '') : convert(value ?? '', { wordwrap: false }).trim();
      const duty = bodyText(r.workContent);
      const requirement = bodyText(r.serviceCondition);
      if (
        !duty &&
        !requirement &&
        (!checkPlaceholderBody || (r.workContent === undefined && r.serviceCondition === undefined))
      )
        throw new SourceError('parse_changed', 'Dayee official job description has no body.');
      return {
        externalJobId: r.postId,
        title: r.postName,
        ...(checkPlaceholderBody && isPlaceholderAtsBody(r.workContent, r.serviceCondition)
          ? { missingOfficialBody: true }
          : {}),
        description: [
          `招聘主体：${r.company}`,
          duty && `工作职责\n${duty}`,
          requirement && `任职要求\n${requirement}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        detailUrl: detailUrl(r.postId),
        recruitmentCategory: category,
        locations:
          r.workPlaceStr?.split(/[、,，]/).filter(Boolean) ??
          r.workPlaceList?.map((place) => place.name).filter(Boolean) ??
          [],
        department: [r.company, r.department].filter(Boolean).join(' / '),
        taxonomyText: r.postTypeName ?? r.postName,
        educationText: r.educationStr ?? r.education ?? null,
        provenance: {
          description: listed
            ? 'list.company + $.workContent + $.serviceCondition'
            : '$.company + $.workContent + $.serviceCondition',
          recruitmentCategory: '$.recruitType',
        },
      };
    },
  });
  const scoped = {
    ...adapter,
    ...(site.direction
      ? {
          categoryId: (raw: unknown) => summary.safeParse(raw).data?.direction ?? null,
          // 官网路径的任一上级均可命中该子类，保留每一层的完整前缀。
          categoryAncestors: (id: string) => {
            const levels = id.split('/');
            return levels.slice(1).map((_, index) => levels.slice(0, index + 1).join('/'));
          },
        }
      : {}),
    ...(site.summaryFamily
      ? { listFamily: (raw: unknown) => summary.safeParse(raw).data?.family ?? null }
      : {}),
  };
  if (!checkPlaceholderBody) return scoped;
  return {
    ...scoped,
    normalize(input, context) {
      // 历史缓存存的是此适配器加上主体和栏目后的正文，移除原包装后再次判断。
      const fields = input.detail;
      if (fields && !fields.missingOfficialBody && fields.description.startsWith('招聘主体：')) {
        const sections = fields.description
          .replace(/^招聘主体：[^\n]*(?:\n|$)/u, '')
          .split(/^(?:工作职责|任职要求)\r?$/mu);
        if (isPlaceholderAtsBody(...sections))
          return adapter.normalize(
            { ...input, detail: { ...fields, missingOfficialBody: true } },
            context,
          );
      }
      return adapter.normalize(input, context);
    },
  };
}
