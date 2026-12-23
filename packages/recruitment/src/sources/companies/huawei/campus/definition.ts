import { SourceError, type JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import {
  appendQuery,
  createScriptedAdapter,
  jsonRequest,
  type ScriptedAdapterDefinition,
} from '../../../shared/scripted/adapter.js';
import type { ScriptedConfig } from '../../../shared/scripted/schemas.js';
import { isRecord } from '../../../shared/browser/json-protocol.js';
import { huaweiCampusJobSchema } from './schemas.js';
import {
  assertHuaweiCategory,
  assertHuaweiEntry,
  huaweiCampusScopes,
  includeHuaweiGraduate,
} from './scope.js';

/** 入口决定目标性质，缺少「实习」字样的职位在发现和归一化时也须一致。 */
function definition(
  key: keyof typeof huaweiCampusScopes,
  entryUrl: string,
): ScriptedAdapterDefinition {
  const scope = huaweiCampusScopes[key];
  return {
    key,
    company: { slug: 'huawei', name: '华为' },
    recruitmentType: 'campus',
    fixedRecruitmentCategory: scope.category,
    entryUrl,
    hosts: ['apigw-dgg-b0.huawei.com', 'career.huawei.com'],
    recordSchema: {
      parse(value) {
        // 先核对渠道，防止正文损坏时进入单条隔离分支而放过跨渠道记录。
        if (isRecord(value)) assertHuaweiCategory(scope.category, value);
        return huaweiCampusJobSchema.parse(value);
      },
    },
    jobUrl: (record) => {
      const id = record.advertisementId;
      if (typeof id !== 'string' && typeof id !== 'number')
        throw new SourceError('parse_changed', 'Huawei job record has no advertisement ID.');
      return `https://career.huawei.com/cn/job-details?advertisementId=${encodeURIComponent(String(id))}`;
    },
    transport: 'browser',
    browser: {
      listEndpointPath: '/api/apig/channelhw/recruitmentPosition/pub/getJobPage',
      responseShape: 'huawei-campus',
      categoryId: (raw) => huaweiCampusJobSchema.safeParse(raw).data?.category ?? null,
      ...(scope.category === 'campus' ? { includeRecord: includeHuaweiGraduate } : {}),
      assertPageUrl(url) {
        assertHuaweiEntry(key, url);
      },
    },
    request: ({ config, page, requestId, signal, timeoutMs }) =>
      jsonRequest({
        sourceKey: key,
        requestId,
        url: appendQuery(
          'https://apigw-dgg-b0.huawei.com/api/apig/channelhw/recruitmentPosition/pub/getJobPage',
          { 'X-HW-ID': config.hwId },
        ),
        hosts: ['apigw-dgg-b0.huawei.com'],
        signal,
        body: {
          curPage: page,
          pageSize: config.pageSize,
          jobType: 'CR',
          recruitmentType: scope.recruitmentType,
        },
        headers: {
          origin: 'https://career.huawei.com',
          referer: 'https://career.huawei.com/',
          'X-HW-ID': config.hwId,
          'x-language': 'zh_CN',
        },
        timeoutMs,
      }),
  };
}

/** 来源适配器使用的稳定配置或常量。 */
export const huaweiDefinition = definition(
  'huawei.intern',
  'https://career.huawei.com/cn/campus-recruitment-job-list?recruitmentType=INTERN',
);

/** 来源适配器使用的稳定配置或常量。 */
export const huaweiCampusDefinition = definition(
  'huawei.campus',
  'https://career.huawei.com/cn/campus-recruitment-job-list',
);

/** 招聘来源适配器实例。 */
export const createHuaweiAdapter = (): JobSourceAdapter<ScriptedConfig, never> =>
  createScriptedAdapter(huaweiDefinition);

/** 招聘来源适配器实例。 */
export const createHuaweiCampusAdapter = (): JobSourceAdapter<ScriptedConfig, never> =>
  createScriptedAdapter(huaweiCampusDefinition);
