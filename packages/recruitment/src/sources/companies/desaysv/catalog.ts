import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const base = 'https://yesv-desaysv.jobs.feishu.cn';
export const intern = base + '/884400/position/list';
export const campus = base + '/campus/position/list';
export const social = base + '/index/position/list';

/** 实习门户发布部分应届生岗位，校园门户也发布部分实习，两者有重复编号。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 814,
  slug: 'desaysv',
  name: '德赛西威',
  industry: '智能汽车',
  aliases: ['Desay SV', '惠州市德赛西威汽车电子股份有限公司'],
  portals: [
    { sourceId: 8141, supported: true, channel: 'intern', recruitmentType: 'campus', url: intern },
    { sourceId: 8142, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    { sourceId: 8143, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
