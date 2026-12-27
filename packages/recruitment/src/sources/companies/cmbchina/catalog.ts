import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

export const origin = 'https://career.cmbchina.com';
// 同一校园站有两个互斥的招聘类型，链接和请求都使用官网发布的项目编号。
export const projects = {
  intern: 'DF94FD6D-26D3-4A19-9E69-577C4BA1DE82',
  campus: '96574F8D-C7ED-4772-AE7C-BAC896D190C1',
};

/** 招商银行总行招聘门户统一发布各分行和直属单位的职位。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 883,
  slug: 'cmbchina',
  name: '招商银行',
  aliases: ['招商银行股份有限公司', 'China Merchants Bank', '招行'],
  industry: '银行',
  portals: [
    {
      sourceId: 8831,
      supported: true,
      channel: 'intern',
      recruitmentType: 'campus',
      url: origin + '/positionlist/' + projects.intern,
    },
    {
      sourceId: 8832,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: origin + '/positionlist/' + projects.campus,
    },
    {
      sourceId: 8833,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: origin + '/social/home',
    },
  ],
});
