import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 当升科技官网导航确认的独立招聘门户。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 261,
  slug: 'easpring',
  protocol: { kind: 'moka' },
  name: '当升科技',
  aliases: ['北京当升材料科技股份有限公司'],
  industry: '新能源',
  portals: [
    {
      sourceId: 802,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://app.mokahr.com/campus-recruitment/easpring/102152#/jobs',
    },
  ],
});
