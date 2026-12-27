import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';
import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';
import type { CompanySourceMember } from '../../catalog/industry-package.js';

const company = {
  slug: 'primarius',
  name: '概伦电子',
  aliases: ['Primarius', '上海概伦电子股份有限公司'],
  industry: '半导体',
};

/** 概伦电子北森门户只发布校招，未展示的模板栏目不当作独立渠道。 */
export const campusMember = defineBeisenCompany({
  id: 855,
  ...company,
  supportStatus: 'supported',
  direction: 'ClassificationOne',
  sources: [
    {
      host: 'primarius.zhiye.com',
      portalId: '343f27d3-d4ac-4f31-96f5-e184efacc8e2',
      id: 8551,
      channel: 'campus',
      route: 'campus',
      categories: ['2'],
    },
  ],
});

/** 社会招聘使用企业官网的分页职位，校招以有独立编号的北森站为准。 */
export const socialPage = (page: number): string =>
  'https://www.primarius-tech.com/training/list.html?cid=4&page=' + String(page);

const socialMember = defineOfficialPortalCompany({
  companyId: 855,
  ...company,
  portals: [
    {
      sourceId: 8552,
      channel: 'social',
      recruitmentType: 'social',
      supported: true,
      url: socialPage(1),
    },
  ],
});

/** 只登记一份企业和三个逻辑渠道，不重复注册同一职位的不同官网入口。 */
export const companySourceMember: CompanySourceMember = {
  key: company.slug,
  catalog: [
    ...campusMember.catalog.filter((entry) => entry.channel.type !== 'social'),
    ...socialMember.catalog.filter((entry) => entry.channel.type === 'social'),
  ],
};
