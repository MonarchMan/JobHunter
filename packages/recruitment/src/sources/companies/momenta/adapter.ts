import type { JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import { createFeishuChannelAdapter } from '../../shared/feishu/adapter.js';
import { mergeFeishuPortals } from '../../shared/feishu/merge-portals.js';
import type { ScriptedConfig } from '../../shared/scripted/schemas.js';

/** Momenta 校招分布在两个公开门户；同一官方 ID 只发布一次，所有入口共同决定覆盖状态。 */
export function createMomentaCampusAdapter(): JobSourceAdapter<ScriptedConfig, never> {
  const create = (portal: 'campus' | 'intern'): JobSourceAdapter<ScriptedConfig, never> =>
    createFeishuChannelAdapter({
      company: { slug: 'momenta', name: 'Momenta' },
      direction: 'category',
      channel: 'campus',
      portalCategory: portal === 'campus' ? 'campus' : 'internship',
      entryUrl: `https://momenta.jobs.feishu.cn/${portal}/position/list`,
    });
  return mergeFeishuPortals(['campus', create('campus')], ['intern', create('intern')]);
}
