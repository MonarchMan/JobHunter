import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 银河通用的校园入口同时发布日常实习与应届岗位。 */
const campusUrl = 'https://app.mokahr.com/campus-recruitment/yinhetongyong/165930/#/jobs';

/** 只采集当前在用的 Moka 招聘站，不注册其飞书草稿站。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 361,
  slug: 'galbot',
  protocol: { kind: 'moka-card' },
  name: '银河通用机器人',
  aliases: ['Galbot', '北京银河通用机器人有限公司'],
  industry: '具身智能',
  portals: [
    {
      sourceId: 1224,
      supported: true,
      channel: 'intern',
      recruitmentType: 'campus',
      url: campusUrl,
    },
    {
      sourceId: 1225,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: campusUrl,
    },
    {
      sourceId: 1226,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://app.mokahr.com/social-recruitment/yinhetongyong/165929/#/jobs',
    },
  ],
});
