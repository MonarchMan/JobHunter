import type { SourceChannel } from '../../catalog/types.js';
import { createDayeeAdapter } from '../../shared/dayee/adapter.js';

/** 紫光展锐官网分别链接社会套件和校园套件，校园套件明确提供实习分区。 */
export const unisocSites = {
  intern: { suite: 'SU629649680dcad452299568a2', type: 12, path: 'interns' },
  campus: { suite: 'SU629649680dcad452299568a2', type: 1, path: 'school' },
  social: { suite: 'SU650d409e6202cc7d7a295264', type: 2, path: 'social' },
};

/** 以官方 recruitType 识别三类招聘，保留主体及部门，不按标题或 workTypeStr 猜测。 */
export function createUnisocAdapter(channel: SourceChannel): ReturnType<typeof createDayeeAdapter> {
  const site = unisocSites[channel];
  return createDayeeAdapter({ slug: 'unisoc', name: '紫光展锐' }, channel, {
    entryUrl: `https://wecruit.hotjob.cn/${site.suite}/pb/${site.path}.html`,
    type: site.type,
    postType: channel === 'intern' ? 'intern' : channel === 'campus' ? 'campus' : 'society',
    direction: 'postTypeCode',
    ...(channel === 'intern' ? { summaryFamily: 'postTypeName' } : {}),
  });
}
