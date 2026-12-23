import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 数字路径是官方校园门户，前导零属于路径。 */
const campus = 'https://infinigence.jobs.feishu.cn/088717/position/list';

/** 无问芯穹的校园门户同时公开校招正式和实习职位。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 301,
  slug: 'infinigence',
  protocol: {
    kind: 'feishu',
    directionBySource: { 'infinigence.intern': 'category', 'infinigence.campus': 'category' },
  },
  name: '无问芯穹',
  aliases: ['Infinigence AI'],
  industry: '人工智能',
  portals: [
    { sourceId: 1003, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 1004, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1005,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://infinigence.jobs.feishu.cn/infinigence/position/list',
    },
  ],
});
