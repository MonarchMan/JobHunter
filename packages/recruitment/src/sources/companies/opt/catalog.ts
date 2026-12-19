import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const dayee = 'https://opt.hotjob.cn/SU6a8562191ad6db7cf8087df0/pb/';
export const school = `${dayee}school.html`;
export const society = `${dayee}social.html`;

/** 公司站和大易社招使用不同的职位编号、正文和发布批次，作为两个独立来源。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 830,
  slug: 'opt',
  name: '奥普特',
  aliases: ['OPT', '广东奥普特科技股份有限公司'],
  industry: '智能制造',
  portals: [
    { sourceId: 8301, supported: true, channel: 'campus', recruitmentType: 'campus', url: school },
    {
      sourceId: 8302,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://www.optmv.com/join/society.html',
    },
    {
      sourceId: 8303,
      supported: true,
      channel: 'social',
      partition: 'dayee',
      recruitmentType: 'social',
      url: society,
    },
  ],
});
