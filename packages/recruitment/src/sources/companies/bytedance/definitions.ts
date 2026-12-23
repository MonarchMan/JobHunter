import type { JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import { officialSyncPageSize } from '../../catalog/official-page-size.js';
import {
  appendQuery,
  createScriptedAdapter,
  jsonRequest,
  type ScriptedAdapterDefinition,
} from '../../shared/scripted/adapter.js';
import type { ScriptedConfig } from '../../shared/scripted/schemas.js';
import { byteDanceJobSchema } from './schemas.js';

/** 执行来源数据的解析、转换、请求或分页逻辑。 */
function requestFor(key: 'bytedance.social' | 'bytedance.campus', portalType: number) {
  return ({
    config,
    page,
    requestId,
    signal,
    timeoutMs,
  }: Parameters<ScriptedAdapterDefinition['request']>[0]) => {
    const offset = (page - 1) * config.pageSize;
    const campus = key === 'bytedance.campus';
    return jsonRequest({
      sourceKey: key,
      requestId,
      url: appendQuery('https://jobs.bytedance.com/api/v1/search/job/posts', {
        keyword: config.keyword,
        limit: config.pageSize,
        offset,
        portal_type: portalType,
        portal_entrance: config.portalEntrance,
        _signature: config.signature ?? undefined,
      }),
      hosts: ['jobs.bytedance.com'],
      signal,
      body: {
        keyword: config.keyword,
        limit: config.pageSize,
        offset,
        job_category_id_list: [],
        tag_id_list: [],
        location_code_list: [],
        subject_id_list: [],
        recruitment_id_list: [],
        portal_type: portalType,
        job_function_id_list: [],
        storefront_id_list: [],
        portal_entrance: config.portalEntrance,
      },
      headers: {
        origin: 'https://jobs.bytedance.com',
        referer: campus
          ? 'https://jobs.bytedance.com/campus/position'
          : 'https://jobs.bytedance.com/experienced/position',
      },
      timeoutMs,
    });
  };
}

/** 来源适配器使用的稳定配置或常量。 */
export const bytedanceDefinition: ScriptedAdapterDefinition = {
  key: 'bytedance.social',
  company: { slug: 'bytedance', name: '字节跳动' },
  recruitmentType: 'social',
  entryUrl: appendQuery('https://jobs.bytedance.com/experienced/position', {
    limit: officialSyncPageSize,
  }),
  hosts: ['jobs.bytedance.com'],
  recordSchema: byteDanceJobSchema,
  transport: 'browser',
  browser: {
    listEndpointPath: '/api/v1/search/job/posts',
    responseShape: 'ats-job-posts',
    direction: 'category',
    // 父类请求也返回子类。使用一级编号关联静态映射。
    categoryId(raw) {
      const category = byteDanceJobSchema.safeParse(raw).data?.job_category;
      const id =
        category?.depth === 1 ? category.id : category?.depth === 2 ? category.parent?.id : null;
      return typeof id === 'string' && /^\d+$/u.test(id) ? id : null;
    },
  },
  requiresRuntimeToken: 'signature',
  request: requestFor('bytedance.social', 2),
};

/** 来源适配器使用的稳定配置或常量。 */
export const bytedanceCampusDefinition: ScriptedAdapterDefinition = {
  ...bytedanceDefinition,
  key: 'bytedance.campus',
  recruitmentType: 'campus',
  entryUrl: appendQuery('https://jobs.bytedance.com/campus/position', {
    limit: officialSyncPageSize,
  }),
  request: requestFor('bytedance.campus', 3),
};

/** 招聘来源适配器实例。 */
export const createByteDanceAdapter = (): JobSourceAdapter<ScriptedConfig, never> =>
  createScriptedAdapter(bytedanceDefinition);
/** 招聘来源适配器实例。 */
export const createByteDanceCampusAdapter = (): JobSourceAdapter<ScriptedConfig, never> =>
  createScriptedAdapter(bytedanceCampusDefinition);
