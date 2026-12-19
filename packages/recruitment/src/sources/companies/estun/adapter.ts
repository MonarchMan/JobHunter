import type { SourceChannel } from '../../catalog/types.js';
import { createBeisenManufacturingAdapter } from '../../shared/beisen/adapter.js';

/** 埃斯顿官网链接的北森招聘门户，按官方类别分成三个渠道。 */
export function createEstunAdapter(
  channel: SourceChannel,
): ReturnType<typeof createBeisenManufacturingAdapter> {
  return createBeisenManufacturingAdapter(
    { slug: 'estun', name: '埃斯顿' },
    'estun1.zhiye.com',
    channel,
    { direction: 'ClassificationOne' },
  );
}
