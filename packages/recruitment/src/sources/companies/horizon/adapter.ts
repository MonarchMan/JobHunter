import type { SourceChannel } from '../../catalog/types.js';
import { createDayeeAdapter } from '../../shared/dayee/adapter.js';

/** 地平线的社招与校园套件分别发布，实习属于校园套件的独立类型。 */
export const horizonSites = {
  intern: { suite: 'SU6409ef49bef57c635fd390a6', type: 12, path: 'interns', postType: 'intern' },
  campus: { suite: 'SU6409ef49bef57c635fd390a6', type: 1, path: 'school', postType: 'campus' },
  social: { suite: 'SU64819a4f2f9d2433ba8b043a', type: 2, path: 'social', postType: 'society' },
} as const;

/** 将既有地平线套件绑定到大易公开协议，保留其发布主体与逻辑渠道。 */
export function createHorizonAdapter(
  channel: SourceChannel,
): ReturnType<typeof createDayeeAdapter> {
  const site = horizonSites[channel];
  return createDayeeAdapter({ slug: 'horizon', name: '地平线' }, channel, {
    entryUrl: `https://wecruit.hotjob.cn/${site.suite}/pb/${site.path}.html`,
    type: site.type,
    postType: site.postType,
    direction: 'postTypeCode',
    ...(channel === 'intern' ? { summaryFamily: 'postTypeName' } : {}),
  });
}
