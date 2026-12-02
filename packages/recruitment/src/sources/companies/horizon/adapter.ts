import type { SourceChannel } from '../../catalog/types.js';
import { createDayeeAdapter } from '../../shared/dayee/adapter.js';

/** 地平线官网链接的社招与校园套件；实习属于校园套件的独立类型。 */
export const horizonSites = {
  intern: { suite: 'SU6409ef49bef57c635fd390a6', type: 12, path: 'interns' },
  campus: { suite: 'SU6409ef49bef57c635fd390a6', type: 1, path: 'school' },
  social: { suite: 'SU64819a4f2f9d2433ba8b043a', type: 2, path: 'social' },
} as const;

/** 共享大易协议保留招聘主体和现有身份、版本、限流及详情行为。 */
export function createHorizonAdapter(
  channel: SourceChannel,
): ReturnType<typeof createDayeeAdapter> {
  return createDayeeAdapter({ slug: 'horizon', name: '地平线' }, horizonSites, channel);
}
