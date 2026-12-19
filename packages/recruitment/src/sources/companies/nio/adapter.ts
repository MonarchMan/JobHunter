import type { JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import { createFeishuChannelAdapter } from '../../shared/feishu/adapter.js';
import { mergeFeishuPortals } from '../../shared/feishu/merge-portals.js';
import type { ScriptedConfig } from '../../shared/scripted/schemas.js';

/** 蔚来实习分布在两个公开门户；同一官方 ID 只发布一次，所有入口共同决定覆盖状态。 */
export function createNioInternAdapter(): JobSourceAdapter<ScriptedConfig, never> {
  const create = (portal: string): JobSourceAdapter<ScriptedConfig, never> =>
    createFeishuChannelAdapter({
      company: { slug: 'nio', name: '蔚来' },
      direction: 'functionCategory',
      channel: 'intern',
      entryUrl: `https://nio.jobs.feishu.cn/${portal}/position/list`,
    });
  return mergeFeishuPortals(['campus', create('campus')], ['social', create('index')]);
}
