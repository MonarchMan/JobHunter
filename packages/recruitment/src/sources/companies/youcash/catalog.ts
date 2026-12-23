import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://is35svcbne.jobs.feishu.cn/youcash/position/list';

/** 中邮消费金融的校园分区同时包含正式岗位和实习岗位。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 401,
  slug: 'youcash',
  protocol: { kind: 'feishu', directionBySource: { 'youcash.social': 'category' } },
  name: '中邮消费金融',
  aliases: ['中邮消费金融有限公司', '中邮消金'],
  industry: '金融科技',
  portals: [
    { sourceId: 1403, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 1404, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1405,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://is35svcbne.jobs.feishu.cn/index/position/list',
    },
  ],
});
