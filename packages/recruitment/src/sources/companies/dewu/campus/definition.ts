import type { JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import { officialSyncPageSize } from '../../../catalog/official-page-size.js';
import { createFeishuChannelAdapter } from '../../../shared/feishu/adapter.js';
import {
  appendQuery,
  createScriptedAdapter,
  jsonRequest,
  type ScriptedAdapterDefinition,
} from '../../../shared/scripted/adapter.js';
import type { ScriptedConfig } from '../../../shared/scripted/schemas.js';
import { dewuCampusJobSchema } from './schemas.js';

/** 社招保留已有独立门户及其类别映射。 */
function socialDefinition(): ScriptedAdapterDefinition {
  const key = 'dewu.social';
  return {
    key,
    company: { slug: 'dewu', name: '得物' },
    recruitmentType: 'social',
    fixedRecruitmentCategory: 'social',
    entryUrl: 'https://poizon.jobs.feishu.cn/index/position',
    hosts: ['poizon.jobs.feishu.cn'],
    recordSchema: dewuCampusJobSchema,
    transport: 'browser',
    browser: {
      direction: 'functionCategory',
      listEndpointPath: '/api/v1/search/job/posts',
      responseShape: 'ats-job-posts',
      skipRecord(record) {
        // 社招与校园门户同样存在官网空正文记录；只跳过内容处理，不能让整渠道失败。
        const description =
          typeof record.description === 'string' && record.description.trim() ? true : false;
        const requirement =
          typeof record.requirement === 'string' && record.requirement.trim() ? true : false;
        if (description || requirement) return undefined;
        return { reason: 'missing_official_body', recruitmentCategory: 'social' };
      },
    },
    requiresRuntimeToken: 'signature',
    request: ({ config, page, requestId, signal, timeoutMs }) => {
      const offset = (page - 1) * config.pageSize;
      return jsonRequest({
        sourceKey: key,
        requestId,
        url: appendQuery('https://poizon.jobs.feishu.cn/api/v1/search/job/posts', {
          keyword: config.keyword,
          limit: config.pageSize,
          offset,
          subject_id_list: config.subjectIdList.join(','),
          portal_type: 6,
          portal_entrance: config.portalEntrance,
          _signature: config.signature ?? undefined,
        }),
        hosts: ['poizon.jobs.feishu.cn'],
        signal,
        body: {
          keyword: config.keyword,
          limit: config.pageSize,
          offset,
          job_category_id_list: [],
          tag_id_list: [],
          location_code_list: [],
          subject_id_list: config.subjectIdList,
          recruitment_id_list: [],
          portal_type: 6,
          job_function_id_list: [],
          storefront_id_list: [],
          portal_entrance: config.portalEntrance,
        },
        headers: {
          origin: 'https://poizon.jobs.feishu.cn',
          referer: 'https://poizon.jobs.feishu.cn/578078/position/list',
        },
        timeoutMs,
      });
    },
  };
}

/** 校园门户同页混合实习和正式校招；按记录识别类型，不按入口猜测。 */
function createDewuSchoolAdapter(
  channel: 'campus' | 'intern',
): JobSourceAdapter<ScriptedConfig, never> {
  const adapter = createFeishuChannelAdapter({
    company: { slug: 'dewu', name: '得物' },
    direction: 'functionCategory',
    channel,
    entryUrl: `https://poizon.jobs.feishu.cn/578078/position/list?keywords=&category=&location=&project=7623619302324226314%2C7309753987297167679&type=&job_hot_flag=&current=1&limit=${String(officialSyncPageSize)}&functionCategory=&tag=`,
  });
  return {
    ...adapter,
    metadata: { ...adapter.metadata, defaultRateLimit: { requestsPerMinute: 12, burst: 1 } },
  };
}

/** 读取校园门户中官方归类为校招的职位。 */
export const createDewuAdapter = (): JobSourceAdapter<ScriptedConfig, never> =>
  createDewuSchoolAdapter('campus');

/** 读取校园门户中官方归类为实习的职位。 */
export const createDewuInternAdapter = (): JobSourceAdapter<ScriptedConfig, never> =>
  createDewuSchoolAdapter('intern');

/** 招聘来源适配器实例。 */
export const createDewuSocialAdapter = (): JobSourceAdapter<ScriptedConfig, never> =>
  createScriptedAdapter(socialDefinition());
