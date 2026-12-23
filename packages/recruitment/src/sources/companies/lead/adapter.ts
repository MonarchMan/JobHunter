import type { SourceChannel } from '../../catalog/types.js';
import { createBeisenManufacturingAdapter } from '../../shared/beisen/adapter.js';

/** 先导智能官网链接的北森招聘门户，保留独立公司与来源身份。 */
export function createLeadAdapter(
  channel: SourceChannel,
): ReturnType<typeof createBeisenManufacturingAdapter> {
  return createBeisenManufacturingAdapter(
    { slug: 'lead', name: '先导智能' },
    'leadchina.zhiye.com',
    channel,
    channel === 'intern' ? {} : { direction: 'ClassificationOne' },
  );
}
