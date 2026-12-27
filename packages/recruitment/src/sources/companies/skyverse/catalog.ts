import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';
import type { SourceChannel } from '../../catalog/types.js';

/** 官网三个国内招聘栏目独立分页，海外专栏不并入。 */
export const skyverseChannels = {
  intern: { id: 8581, setting: '5', label: '实习生招聘' },
  campus: { id: 8582, setting: '4', label: '校园招聘' },
  social: { id: 8583, setting: '3', label: '社会招聘' },
} as const;

/** 中科飞测页码从 1 开始，链接使用官网带尾斜杠的路径。 */
export function skyverseList(channel: SourceChannel, page: number): string {
  return 'https://job.skyverse.cn/req/' + channel + '-list/?page=' + String(page);
}

/** 企业官网招聘栏目按实际发布入口划分，实习栏目也包含兼职校园大使。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 858,
  slug: 'skyverse',
  name: '中科飞测',
  aliases: ['Skyverse', '深圳中科飞测科技股份有限公司'],
  industry: '半导体',
  portals: (['intern', 'campus', 'social'] as const).map((channel) => ({
    sourceId: skyverseChannels[channel].id,
    supported: true,
    channel,
    recruitmentType: channel === 'social' ? 'social' : 'campus',
    url: skyverseList(channel, 1),
  })),
});
