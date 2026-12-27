import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';
import type { SourceChannel } from '../../catalog/types.js';

export const host = 'www.espressif.com';
export const listPath = '/zh-hans/join-us/job-search';
export const classification = 'field_job_classification_tid';

/** 每个投递项目的标签和官网编号必须配对。 */
export const sections: Record<SourceChannel, Readonly<Record<string, string>>> = {
  intern: { 日常实习: '2569', 领跑者计划: '2571' },
  campus: { 校园招聘: '2575', 星光计划: '2577' },
  social: { 社会招聘: '2579' },
};

/** 实习和校招的列表还须提交父分类；父分类本身不是独立投递项目。 */
export function scopeIds(channel: SourceChannel): string[] {
  const ids = Object.values(sections[channel]);
  if (channel === 'intern') ids.push('2567');
  if (channel === 'campus') ids.push('2573');
  return ids;
}

/** 使用固定分类组合生成官网入口，重置时显式清空关键词，不沿用受污染页面的链接。 */
export function listing(channel: SourceChannel, reset = false): string {
  const url = new URL(listPath, 'https://' + host);
  scopeIds(channel).forEach((id, index) => {
    url.searchParams.set(classification + '[' + String(index) + ']', id);
  });
  if (reset) url.searchParams.set('title', '');
  return url.href;
}

/** 沿用乐鑫的公司和逻辑渠道身份，三个官网列表各自判断覆盖。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 857,
  slug: 'espressif',
  name: '乐鑫科技',
  aliases: ['Espressif Systems', 'Espressif', '乐鑫信息科技（上海）股份有限公司'],
  industry: '半导体',
  portals: [
    {
      sourceId: 8571,
      channel: 'intern',
      recruitmentType: 'campus',
      supported: true,
      url: listing('intern'),
    },
    {
      sourceId: 8572,
      channel: 'campus',
      recruitmentType: 'campus',
      supported: true,
      url: listing('campus'),
    },
    {
      sourceId: 8573,
      channel: 'social',
      recruitmentType: 'social',
      supported: true,
      url: listing('social'),
    },
  ],
});
