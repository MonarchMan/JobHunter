import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 出门问问的公开社招门户只核实到全职性质。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 314,
  slug: 'mobvoi',
  protocol: { kind: 'feishu' },
  name: '出门问问',
  aliases: ['Mobvoi'],
  industry: '人工智能',
  portals: [
    {
      sourceId: 1042,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://mobvoi.jobs.feishu.cn/index/position/list',
    },
  ],
});
