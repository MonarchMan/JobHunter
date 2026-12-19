import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

export const social = 'https://kwh0jtf778.jobs.feishu.cn/index/position/list';
export const intern = 'https://kwh0jtf778.jobs.feishu.cn/073183/position/list';
export const campus = 'https://kwh0jtf778.jobs.feishu.cn/229043/position/list';

/** 禾赛实习和校园站存在交集，按官方性质跨站合并。社招站的实习归入独立分区。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 815,
  slug: 'hesai',
  name: '禾赛科技',
  aliases: ['禾赛', 'Hesai', '上海禾赛科技有限公司'],
  industry: '智能汽车',
  portals: [
    { sourceId: 8151, supported: true, channel: 'intern', recruitmentType: 'campus', url: intern },
    {
      sourceId: 8152,
      supported: true,
      channel: 'intern',
      partition: 'social',
      recruitmentType: 'social',
      url: social,
    },
    { sourceId: 8153, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    { sourceId: 8154, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
