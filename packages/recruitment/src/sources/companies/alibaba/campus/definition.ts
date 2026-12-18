import type { JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import {
  appendQuery,
  createScriptedAdapter,
  jsonRequest,
  type ScriptedAdapterDefinition,
} from '../../../shared/scripted/adapter.js';
import type { ScriptedConfig } from '../../../shared/scripted/schemas.js';
import { alibabaSocialBaseUrl } from '../catalog.js';
import { alibabaCampusJobSchema } from './schemas.js';

/** 校园官网 searchCondition/list 的 category 字典；社招分区不套用校园 ID。 */
const categories = new Map([
  ['技术类', '11'],
  ['运营类', '3'],
  ['产品类', '1'],
  ['设计类', '5'],
  ['营销类', '22'],
  ['职能类', '23'],
  ['游戏类', '18'],
  ['内容类', '20'],
  ['市场拓展类', '9'],
  ['数据类', '13'],
  ['销售类', '17'],
  ['大模型应用', '28'],
  ['物流类', '21'],
  ['AI Infra', '27'],
  ['客户体验类', '7'],
  ['其他', '19'],
]);

/** 按门户装配匿名列表请求及分类。 */
function definition(options: {
  readonly key: 'alibaba.campus' | 'alibaba.social';
  readonly recruitmentType: 'campus' | 'social';
  readonly entryUrl: string;
}): ScriptedAdapterDefinition {
  const entry = new URL(options.entryUrl);
  return {
    key: options.key,
    company: { slug: 'alibaba', name: '阿里巴巴' },
    recruitmentType: options.recruitmentType,
    ...(options.recruitmentType === 'social'
      ? { fixedRecruitmentCategory: 'social' as const }
      : {}),
    entryUrl: options.entryUrl,
    hosts: [entry.hostname],
    recordSchema: alibabaCampusJobSchema,
    jobUrl: (_record, id) =>
      options.recruitmentType === 'social'
        ? `${entry.origin}/off-campus/position-detail?positionId=${encodeURIComponent(id)}`
        : `${entry.origin}/campus/position/${encodeURIComponent(id)}`,
    transport: 'browser',
    browser: {
      listEndpointPath: '/position/search',
      responseShape: 'alibaba-campus',
      ...(options.recruitmentType === 'campus'
        ? {
            categoryId(raw: unknown): string | null {
              const name = (raw as { categoryName?: unknown } | null)?.categoryName;
              return typeof name === 'string' ? (categories.get(name) ?? null) : null;
            },
          }
        : {}),
      // 社招完整分页常超过通用 120 秒预算；整轮浏览器采集使用 5 分钟。
      operationTimeoutMs: 300_000,
    },
    request: ({ config, page, requestId, signal, timeoutMs }) =>
      jsonRequest({
        sourceKey: options.key,
        requestId,
        url: appendQuery(`${entry.origin}/position/search`, {
          _csrf: config.csrfToken ?? undefined,
        }),
        hosts: [entry.hostname],
        signal,
        body: {
          batchId: options.recruitmentType === 'social' ? '' : config.batchId,
          pageIndex: page,
          pageSize: config.pageSize,
          ...(options.recruitmentType === 'social'
            ? {
                categories: '',
                circleCodes: entry.searchParams.getAll('circleCodes'),
                deptCodes: [],
                key: config.keyword,
                regions: '',
                subCategories: '',
                shareType: '',
                shareId: '',
                myReferralShareCode: '',
              }
            : { customDeptCode: '' }),
          channel: config.channel,
          language: config.language,
        },
        headers: {
          origin: entry.origin,
          referer: options.entryUrl,
        },
        timeoutMs,
      }),
  };
}

/** 来源适配器使用的稳定配置或常量。 */
export const alibabaDefinition = definition({
  key: 'alibaba.campus',
  recruitmentType: 'campus',
  entryUrl: 'https://campus-talent.alibaba.com/campus/position?batchId=100000560002',
});

/** 来源适配器使用的稳定配置或常量。 */
export const alibabaSocialDefinition = definition({
  key: 'alibaba.social',
  recruitmentType: 'social',
  // 原控股招聘站跳转时指定此集团，省略后会混入其他集团职位。
  entryUrl: appendQuery(alibabaSocialBaseUrl, { circleCodes: '60000' }),
});

/** 招聘来源适配器实例。 */
export const createAlibabaAdapter = (): JobSourceAdapter<ScriptedConfig, never> =>
  createScriptedAdapter(alibabaDefinition);

/** 招聘来源适配器实例。 */
export const createAlibabaSocialAdapter = (): JobSourceAdapter<ScriptedConfig, never> =>
  createScriptedAdapter(alibabaSocialDefinition);
