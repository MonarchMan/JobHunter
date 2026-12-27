import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const social = 'https://join.mhfunds.com/index/position/list';

/** 明汯校招与社招同为全职 101，校招职位另有届次尾标，实习年份不改变渠道。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 864,
  slug: 'mhfunds',
  protocol: { kind: 'feishu', campusYearSuffix: true },
  name: '明汯投资',
  aliases: ['上海明汯投资管理有限公司', 'Minghong Investment'],
  industry: '量化与证券',
  portals: [
    { sourceId: 8641, supported: true, channel: 'intern', recruitmentType: 'social', url: social },
    { sourceId: 8643, supported: true, channel: 'campus', recruitmentType: 'social', url: social },
    { sourceId: 8642, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
