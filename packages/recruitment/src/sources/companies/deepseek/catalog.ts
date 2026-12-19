import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** talent.deepseek.com 的职位详情指向署名 DeepSeek 招聘的独立站点。 */
const social = 'https://app.mokahr.com/social-recruitment/high-flyer/140576/#/jobs';

/** 深度求索仅在正文公开实习与全职的范围，未提供独立校园正式分区。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 309,
  slug: 'deepseek',
  name: '深度求索',
  aliases: ['DeepSeek'],
  industry: '人工智能',
  portals: [
    { sourceId: 1030, supported: true, channel: 'intern', recruitmentType: 'social', url: social },
    { sourceId: 1031, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
