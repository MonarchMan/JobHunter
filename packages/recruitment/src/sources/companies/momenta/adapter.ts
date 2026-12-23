import type { JobSourceAdapter } from '@jobhunter/recruitment/source-contracts';
import { createFeishuChannelAdapter } from '../../shared/feishu/adapter.js';
import { mergeFeishuPortals } from '../../shared/feishu/merge-portals.js';
import type { ScriptedConfig } from '../../shared/scripted/schemas.js';

/** Momenta 校招分布在两个公开门户；同一官方 ID 只发布一次，所有入口共同决定覆盖状态。 */
export function createMomentaCampusAdapter(): JobSourceAdapter<ScriptedConfig, never> {
  const create = (portal: 'campus' | 'intern'): JobSourceAdapter<ScriptedConfig, never> =>
    createFeishuChannelAdapter({
      company: { slug: 'momenta', name: 'Momenta' },
      direction: portal === 'campus' ? 'functionCategory' : 'category',
      channel: 'campus',
      portalCategory: portal === 'campus' ? 'campus' : 'internship',
      entryUrl: `https://momenta.jobs.feishu.cn/${portal}/position/list`,
    });
  const secondary = create('intern');
  // 实习门户按职位类别检索，校园门户的职能编号不能发给它。保留原始全量及招聘性质分流。
  return mergeFeishuPortals(
    ['campus', create('campus')],
    [
      'intern',
      {
        ...secondary,
        discover(context) {
          const full = { ...context };
          delete full.categoryIds;
          return secondary.discover(full);
        },
      },
    ],
  );
}
