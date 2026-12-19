import { defineBeisenCompany } from '../../catalog/definitions/beisen.js';
import type { CompanySourceMember } from '../../catalog/industry-package.js';

/** 厦钨社招北森门户首页「校园招聘」链接指向的本届招聘项目。 */
export const campusEntry = 'https://campus.51job.com/cxtc2027/job.html';

/** 厦钨官网把社招导向北森；校园导航外链到独立的应届生项目站点。 */
export const socialMember = defineBeisenCompany({
  id: 206,
  slug: 'cxtc',
  supportStatus: 'supported',
  name: '厦钨',
  industry: '新能源',
  aliases: ['厦门钨业股份有限公司', '厦门钨业'],
  sources: [
    {
      id: 614,
      channel: 'social',
      host: 'cxtc.zhiye.com',
      route: 'social',
      categories: ['1'],
      portalId: '',
    },
  ],
});

/** 同一公司下的北森社招和前程无忧校招分别注册、执行和计量。 */
export const companySourceMember: CompanySourceMember = {
  key: socialMember.key,
  catalog: [
    ...socialMember.catalog.filter((entry) => entry.channel.type !== 'campus'),
    {
      company: socialMember.company,
      channel: {
        id: '018f0000-0000-7000-8200-000000020602',
        slug: 'cxtc-campus',
        type: 'campus',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000616',
          slug: 'cxtc-campus',
          adapterKey: 'cxtc.campus',
          recruitmentType: 'campus',
          baseUrl: campusEntry,
          config: {},
          enabledByDefault: true,
          supportStatus: 'supported',
          supportNote: null,
          coverageRole: 'required',
          defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
        },
      ],
    },
  ],
};
