import type { SourceChannel } from '../../catalog/types.js';
import { createBeisenManufacturingAdapter } from '../../shared/beisen/adapter.js';

/** 豪威集团官网链接至国内北森门户；保留官方类别和 UUID，不混入海外 Jobvite 数据。 */
export function createOmnivisionAdapter(
  channel: SourceChannel,
): ReturnType<typeof createBeisenManufacturingAdapter> {
  return createBeisenManufacturingAdapter(
    { slug: 'omnivision', name: '豪威集团' },
    'ovt-omnivision.zhiye.com',
    channel,
    channel === 'intern' ? {} : { direction: 'ClassificationOne' },
  );
}
