import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const social = 'https://wdh.jobs.feishu.cn/index/position/list';

/** 水滴的日常实习在社会招聘门户，官网性质为 301 实习。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 402,
  slug: 'waterdrop',
  protocol: { kind: 'feishu', directionBySource: { 'waterdrop.campus': 'category' } },
  name: '水滴公司',
  aliases: ['Waterdrop', '水滴集团'],
  industry: '金融科技',
  portals: [
    { sourceId: 1406, supported: true, channel: 'intern', recruitmentType: 'social', url: social },
    {
      sourceId: 1407,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://wdh.jobs.feishu.cn/345030/position/list',
    },
    { sourceId: 1408, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
