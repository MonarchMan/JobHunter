import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 众擎同一校园分区中同时存在正式校招和实习职位。 */
const campusUrl = 'https://dx3a2bminsq.jobs.feishu.cn/934647/position/list';

/** 通过渠道视图单独读取众擎实习、校招和社招。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 357,
  slug: 'engineai',
  protocol: { kind: 'feishu' },
  name: '众擎机器人',
  aliases: ['ENGINEAI', '深圳众擎机器人科技股份有限公司'],
  industry: '具身智能',
  portals: [
    {
      sourceId: 1216,
      supported: true,
      channel: 'intern',
      recruitmentType: 'campus',
      url: campusUrl,
    },
    {
      sourceId: 1217,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: campusUrl,
    },
    {
      sourceId: 1218,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://dx3a2bminsq.jobs.feishu.cn/index/position/list',
    },
  ],
});
