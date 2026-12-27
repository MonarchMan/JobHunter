import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const campus = 'https://campus.webank.com/campus-recruitment/webankhr/';

/** 微众银行的实习招聘和当届校招使用不同的校园项目，不能共用站点号。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 862,
  slug: 'webank',
  name: '微众银行',
  industry: '银行',
  aliases: ['深圳前海微众银行股份有限公司', 'WeBank'],
  protocol: { kind: 'moka-jobs' },
  portals: [
    {
      sourceId: 8621,
      supported: true,
      channel: 'intern',
      recruitmentType: 'campus',
      url: `${campus}16056#/jobs`,
    },
    {
      sourceId: 8622,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: `${campus}20060#/jobs`,
    },
  ],
});
