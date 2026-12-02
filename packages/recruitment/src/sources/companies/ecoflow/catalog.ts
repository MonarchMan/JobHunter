import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 两个官网分区：校园列表同时包含实习、应届项目，每条依官方 recruit_type 分类。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 260,
  slug: 'ecoflow',
  name: '正浩创新',
  aliases: ['EcoFlow', '深圳市正浩创新科技股份有限公司'],
  industry: '新能源',
  portals: [
    {
      sourceId: 800,
      supported: true,
      channel: 'campus',
      recruitmentType: 'mixed',
      url: 'https://jobs.ecoflow.com/602892/position/list',
    },
    {
      sourceId: 801,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://jobs.ecoflow.com/index/position/list',
    },
  ],
});
