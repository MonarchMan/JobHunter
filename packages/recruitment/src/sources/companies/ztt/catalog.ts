import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 集团主表保留未知类别；本届校招由前程无忧承载企业自己的专题。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 267,
  slug: 'ztt',
  name: '中天科技',
  aliases: ['中天科技集团有限公司', '江苏中天科技股份有限公司'],
  industry: '新能源',
  portals: [
    {
      sourceId: 813,
      supported: true,
      channel: 'social',
      recruitmentType: 'mixed',
      url: 'https://www.ztt.cn/job.html',
    },
    {
      sourceId: 814,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://campus.51job.com/ztt/positions.html',
    },
  ],
});
