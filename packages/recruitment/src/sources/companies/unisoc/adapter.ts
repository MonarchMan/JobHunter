import type { SourceChannel } from '../../catalog/types.js';
import { createDayeeAdapter, type DayeeSites } from '../../shared/dayee/adapter.js';

/** 紫光展锐官网分别链接社会套件和校园套件，校园套件明确提供实习分区。 */
export const unisocSites: DayeeSites = {
  intern: { suite: 'SU629649680dcad452299568a2', type: 12, path: 'interns' },
  campus: { suite: 'SU629649680dcad452299568a2', type: 1, path: 'school' },
  social: { suite: 'SU650d409e6202cc7d7a295264', type: 2, path: 'social' },
};

/** 以官方 recruitType 识别三类招聘，保留主体及部门，不按标题或 workTypeStr 猜测。 */
export function createUnisocAdapter(channel: SourceChannel): ReturnType<typeof createDayeeAdapter> {
  return createDayeeAdapter({ slug: 'unisoc', name: '紫光展锐' }, unisocSites, channel);
}
