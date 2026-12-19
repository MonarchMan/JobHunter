import type { SourceChannel } from '../../catalog/types.js';
import { createBeisenManufacturingAdapter } from '../../shared/beisen/adapter.js';

/** 宇树北森按官方类别采集，独立来源身份不覆盖既有官网社招入口。 */
export function createUnitreeBeisenAdapter(
  channel: SourceChannel,
): ReturnType<typeof createBeisenManufacturingAdapter> {
  return createBeisenManufacturingAdapter(
    { slug: 'unitree', name: '宇树科技' },
    'unitree.zhiye.com',
    channel,
    { sourceKey: `unitree.${channel}.beisen`, direction: 'ClassificationOne' },
  );
}
