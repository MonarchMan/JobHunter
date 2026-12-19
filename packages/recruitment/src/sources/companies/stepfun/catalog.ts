import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://app.mokahr.com/campus-recruitment/step/94905/#/jobs';
const social = 'https://app.mokahr.com/social-recruitment/step/94904/#/jobs';

/** 阶跃星辰官网的热招与校园入口均可投放实习职位。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 308,
  slug: 'stepfun',
  // 标题栏公开职位性质与地点，展开卡片和独立详情正文相同。
  protocol: { kind: 'moka-card' },
  name: '阶跃星辰',
  aliases: ['StepFun'],
  industry: '人工智能',
  portals: [
    { sourceId: 1026, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1027,
      supported: true,
      channel: 'intern',
      partition: 'social',
      recruitmentType: 'social',
      url: social,
    },
    { sourceId: 1028, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    { sourceId: 1029, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
