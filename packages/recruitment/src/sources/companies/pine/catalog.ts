import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://vb4gv9levr.jobs.feishu.cn/690551/position/list';

/** 磐松资产校园门户包含暑期实习、日常实习和正式校园招聘。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 601,
  slug: 'pine',
  // 依照磐松职位性质拆分正式岗位和两类实习。
  protocol: {
    kind: 'feishu',
    subjects: { 校园招聘: 'campus', 暑期实习: 'internship', 日常实习: 'internship' },
  },
  name: '磐松资产',
  industry: '量化与证券',
  aliases: ['上海磐松私募基金管理有限公司'],
  portals: [
    { sourceId: 2201, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 2202, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    {
      sourceId: 2203,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://vb4gv9levr.jobs.feishu.cn/index/position/list',
    },
  ],
});
