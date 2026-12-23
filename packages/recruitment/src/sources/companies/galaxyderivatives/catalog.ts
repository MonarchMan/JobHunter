import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 银河德睿独立招聘主体，不代替银河证券集团。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 602,
  slug: 'galaxyderivatives',
  protocol: { kind: 'feishu', direction: 'category' },
  name: '银河德睿',
  industry: '量化与证券',
  aliases: ['银河德睿资本管理有限公司'],
  portals: [
    {
      sourceId: 2204,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://galaxyderivatives.jobs.feishu.cn/index/position/list',
    },
  ],
});
