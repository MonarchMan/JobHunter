import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 量派投资官网“联系与招聘”跳转的独立社会招聘站。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 600,
  slug: 'quantpi',
  protocol: { kind: 'feishu' },
  name: '量派投资',
  industry: '量化与证券',
  aliases: ['上海量派投资管理有限公司', 'QuantPi'],
  portals: [
    {
      sourceId: 2200,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://jo0ikgajg1.jobs.feishu.cn/index/position/list',
    },
  ],
});
