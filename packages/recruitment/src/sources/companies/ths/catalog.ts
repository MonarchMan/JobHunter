import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://campus.10jqka.com.cn/job/list?type=school';

/** 同花顺官网以招聘系列区分日常实习、校园招聘与专项计划，社招有单独入口。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 412,
  slug: 'ths',
  name: '同花顺',
  aliases: ['浙江核新同花顺网络信息股份有限公司', 'iFinD'],
  industry: '金融科技',
  portals: [
    { sourceId: 1432, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    { sourceId: 1433, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1434,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://campus.10jqka.com.cn/jobSocial/list?type=social',
    },
  ],
});
