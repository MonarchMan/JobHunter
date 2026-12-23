import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 莉莉丝官网将实习、校园、社会三个招聘门户分别公开。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 500,
  slug: 'lilithgames',
  protocol: {
    kind: 'feishu',
    directionBySource: {
      'lilithgames.campus': 'functionCategory',
      'lilithgames.social': 'functionCategory',
    },
  },
  name: '莉莉丝游戏',
  aliases: ['莉莉丝', 'Lilith Games'],
  industry: '游戏',
  portals: [
    {
      sourceId: 1800,
      supported: true,
      channel: 'intern',
      recruitmentType: 'campus',
      url: 'https://lilithgames.jobs.feishu.cn/intern/position/list',
    },
    {
      sourceId: 1801,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://lilithgames.jobs.feishu.cn/campus/position/list',
    },
    {
      sourceId: 1802,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://lilithgames.jobs.feishu.cn/career/position/list',
    },
  ],
});
