import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 社招卡片上的独立职位链接使用此门户的哈希路由。 */
export const catlSocialEntry = 'https://talent.catl.com/social-recruitment/catlhr/98098#/jobs';

/** 同一宁德时代校招租户按官网导航顺序发布，多个专题可能展示相同职位。 */
export const catlCampusPortals = [
  { key: 'global', url: 'https://app.mokahr.com/campus-recruitment/catlhr/148948#/jobs' },
  { key: 'phd', url: 'https://app.mokahr.com/campus-recruitment/catlhr/142992#/jobs' },
  { key: 'ctp', url: 'https://app.mokahr.com/campus-recruitment/catlhr/143035#/jobs' },
  { key: 'technical', url: 'https://app.mokahr.com/campus-recruitment/catlhr/149434#/jobs' },
] as const;

/** 宁德时代官网导航确认的独立招聘门户。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 264,
  slug: 'catl',
  name: '宁德时代',
  links: {
    intern: {
      'intern-jobs': {
        label: '实习岗位网申',
        url: 'https://talent.catl.com/social-recruitment/catlhr/98098#/jobs?keyword=实习',
        expiresAt: '2027-01-01T00:00:00+08:00',
      },
    },
  },
  aliases: ['宁德时代新能源科技股份有限公司'],
  industry: '新能源',
  portals: [
    {
      sourceId: 805,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: catlSocialEntry,
    },
    {
      sourceId: 806,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: catlCampusPortals[0].url,
    },
  ],
});
