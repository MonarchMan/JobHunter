import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';
import type { BeisenPortalSource } from '../../catalog/definitions/beisen.js';

export const campus = 'https://www.jaka.com/zh/position/';
export const social = {
  id: 8292,
  channel: 'social',
  host: 'jaka.zhiye.com',
  route: 'social',
  categories: ['1'],
  portalId: '5de1c896-5eed-4345-b6fa-4b9c32048aba',
} as const satisfies BeisenPortalSource;

/** 官网校招直接展示岗位正文，社招跳转北森。北森校园栏目当前没有岗位。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 829,
  slug: 'jaka',
  name: '节卡机器人',
  industry: '智能制造',
  aliases: ['JAKA', '节卡机器人股份有限公司'],
  portals: [
    { sourceId: 8291, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    {
      sourceId: social.id,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: `https://${social.host}/${social.route}/jobs`,
    },
  ],
});
