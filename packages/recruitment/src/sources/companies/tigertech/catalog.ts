import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const social = 'https://tigertech.jobs.feishu.cn/index/position/list';

/** 老虎国际共用公开门户，同时发布全职和实习。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 403,
  slug: 'tigertech',
  // 海外职位由本地准入策略处理。
  protocol: { kind: 'feishu' },
  name: '老虎国际',
  aliases: ['老虎证券', 'Tiger Brokers'],
  industry: '金融科技',
  portals: [
    { sourceId: 1409, supported: true, channel: 'intern', recruitmentType: 'social', url: social },
    { sourceId: 1410, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
