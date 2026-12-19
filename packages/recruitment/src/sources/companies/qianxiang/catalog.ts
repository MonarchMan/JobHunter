import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const social = 'https://lfd4p99lg4.jobs.feishu.cn/index/position/list';

/** 千象资产的实习职位属于社会门户的 301 实习类别。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 603,
  slug: 'qianxiang',
  protocol: { kind: 'feishu' },
  name: '千象资产',
  industry: '量化与证券',
  aliases: ['上海千象资产管理有限公司'],
  portals: [
    { sourceId: 2205, supported: true, channel: 'intern', recruitmentType: 'social', url: social },
    { sourceId: 2206, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
