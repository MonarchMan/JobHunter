import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';

const host = 'smbccn.zhiye.com';
const portalId = '7488580a-53a9-4544-8c1e-e6fe14caeb3f';

/** 三井住友银行仅接入中国区独立招聘门户。 */
export const companySourceMember = defineBeisenCompany({
  id: 553,
  slug: 'smbccn',
  supportStatus: 'supported',
  name: '三井住友银行（中国）',
  industry: '银行',
  aliases: ['三井住友银行（中国）有限公司', 'SMBC China'],
  sources: [
    { id: 2009, channel: 'intern', host, route: 'intern', categories: ['3'], portalId },
    { id: 2010, channel: 'campus', host, route: 'campus', categories: ['2'], portalId },
    { id: 2011, channel: 'social', host, route: 'social', categories: ['1'], portalId },
  ],
});
