import { convert } from 'html-to-text';
import { z } from 'zod';
import { SourceError } from '@jobhunter/recruitment/source-contracts';
import { officialSyncPageSize } from '../../catalog/official-page-size.js';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createMokaAdapter } from '../../shared/moka/adapter.js';
import { isPlaceholderAtsBody } from '../../shared/normalization/ats-job-body.js';
import { parseChinaPublicationTime } from '../../shared/normalization/publication-time.js';
import { createRequiredJsonAdapter, parsePublic } from '../../shared/required-json/adapter.js';
import { companySourceMember, social } from './catalog.js';

const host = 'talent.quectel.com';
const api = 'https://' + host + '/api/recruitment/official/open/job/';
const identity = z.object({
  id: z.string().regex(/^\d+$/u),
  name: z.string().trim().min(1),
  jobTypeName: z.string().trim().min(1),
  releaseTime: z.string().nullish().catch(null),
});
const listed = identity.extend({
  type: z.literal('2'),
  recruitmentType: z.literal('社会招聘'),
  areaName: z.string(),
  modifyTime: z.string(),
});
const pageSchema = z.object({
  current: z.number().int().positive(),
  size: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  records: z.array(listed),
});
const detail = identity.extend({
  description: z.string().nullable(),
  requirements: z.string().nullable(),
  areaInfos: z.array(z.object({ areaName: z.string() })).nullish(),
});

/** 企业社招仅以职位编号标识详情，同一职位的多个招聘城市不能拆成多条记录。 */
function detailUrl(id: string): string {
  return 'https://' + host + '/pos-detail?id=' + id + '&jobAddrId=' + id + '&type=2';
}

/** 列表与详情使用同一业务状态，错误响应不得解释为空列表或空正文。 */
function data(body: unknown): unknown {
  return parsePublic(
    z.object({ code: z.literal(0), success: z.literal(true), data: z.unknown() }),
    body,
  ).data;
}

const socialAdapter = createRequiredJsonAdapter({
  company: { slug: 'quectel', name: '移远通信' },
  channel: 'social',
  entryUrl: social,
  hosts: [host],
  pageSize: officialSyncPageSize,
  allowEmptyList: true,
  detailUrl,
  async readPage(context, page, size) {
    // 1、列表只有职责，无任职要求。保留身份、城市和更新时间作为详情复用证据。
    const response = await context.http.request({
      sourceKey: 'quectel.social',
      requestId: context.requestId,
      url: api + 'list',
      allowedHosts: [host],
      timeoutMs: context.timeoutMs,
      signal: context.signal,
      method: 'POST',
      responseType: 'json',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        addressIdList: [],
        jobTypes: [],
        jobTypeList: [],
        pageNumber: page,
        pageSize: size,
        orderBy: '',
        orderDirection: '',
        type: '2',
        languageIds: [],
        languageLevelIds: [],
      }),
    });
    const result = parsePublic(pageSchema, data(response.body));
    if (result.current !== page)
      throw new SourceError('parse_changed', 'Quectel official page differs.');
    return {
      total: result.total,
      pageSize: result.size,
      records: result.records.map((row) => ({ ...row, category: 'social' as const })),
    };
  },
  async readDetail(context, id, raw) {
    // 2、官网详情不重复标记招聘类别，必须核对社招列表及详情的编号、标题、职类。
    const summary = parsePublic(listed, raw);
    if (summary.id !== id)
      throw new SourceError('parse_changed', 'Quectel social listing identity differs.');
    const response = await context.http.request({
      sourceKey: 'quectel.social',
      requestId: context.requestId,
      url: api + 'detail/' + id,
      allowedHosts: [host],
      timeoutMs: context.timeoutMs,
      signal: context.signal,
      responseType: 'json',
    });
    const row = parsePublic(detail, data(response.body));
    if (row.id !== id || row.name !== summary.name || row.jobTypeName !== summary.jobTypeName)
      throw new SourceError('parse_changed', 'Quectel social detail differs from listing.');
    const locations = row.areaInfos?.map((area) => area.areaName).filter(Boolean);
    return {
      externalJobId: id,
      title: row.name,
      recruitmentCategory: 'social',
      locations: locations?.length ? locations : summary.areaName.split('/').filter(Boolean),
      taxonomyText: row.jobTypeName,
      description:
        convert([row.description, row.requirements].filter(Boolean).join('<br><br>'), {
          wordwrap: false,
        }).trim() || row.name,
      ...(isPlaceholderAtsBody(row.description, row.requirements)
        ? { missingOfficialBody: true }
        : {}),
      detailUrl: detailUrl(id),
      // 列表与详情都可能回显发布日期。modifyTime 仅用于识别变更。
      publishedAtMs:
        parseChinaPublicationTime(row.releaseTime) ??
        parseChinaPublicationTime(summary.releaseTime),
      provenance: {
        description: '$.data.description + $.data.requirements',
        recruitmentCategory: '$.data.records[].recruitmentType',
        publishedAt: '$.data.releaseTime | $.data.records[].releaseTime (Asia/Shanghai)',
      },
    };
  },
});

/** 校园网申使用 Moka 公开职位，社招复用必需详情的分页和入库流程。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'quectel.intern': (registry) => {
      registry.register(createMokaAdapter('quectel.intern'));
    },
    'quectel.campus': (registry) => {
      registry.register(createMokaAdapter('quectel.campus'));
    },
    'quectel.social': (registry) => {
      registry.register(socialAdapter);
    },
  },
};
