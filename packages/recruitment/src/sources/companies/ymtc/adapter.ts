import type { SourceChannel } from '../../catalog/types.js';
import { createBeisenManufacturingAdapter } from '../../shared/beisen/adapter.js';

/** 长江存储使用已核实的北森三类招聘分类，保留原官方 UUID 与完整正文。 */
export function createYmtcAdapter(
  channel: SourceChannel,
): ReturnType<typeof createBeisenManufacturingAdapter> {
  return createBeisenManufacturingAdapter(
    { slug: 'ymtc', name: '长江存储' },
    'ymtc.zhiye.com',
    channel,
    channel === 'intern' ? {} : { direction: 'ClassificationOne' },
  );
}
