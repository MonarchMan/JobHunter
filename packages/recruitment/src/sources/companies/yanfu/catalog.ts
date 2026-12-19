import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const social = 'https://yanfu.jobs.feishu.cn/index/position/list';

/** 衍复的“可实习”标题不参与类别判断，依据官方实习和全职标识分流。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 604,
  slug: 'yanfu',
  protocol: { kind: 'feishu' },
  name: '衍复投资',
  industry: '量化与证券',
  aliases: ['衍复投资管理有限公司'],
  portals: [
    { sourceId: 2207, supported: true, channel: 'intern', recruitmentType: 'social', url: social },
    { sourceId: 2208, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
