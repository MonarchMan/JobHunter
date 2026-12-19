import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 海辰储能的校招与社招公告分别指向这两个署名厦门海辰储能的 Moka 门户。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 226,
  slug: 'hithium',
  protocol: { kind: 'moka' },
  name: '海辰储能',
  links: {
    intern: {
      'intern-jobs': {
        label: '实习岗位网申',
        url: 'https://app.mokahr.com/social-recruitment/hithium/142605/#/jobs?keyword=实习',
        expiresAt: '2027-01-01T00:00:00+08:00',
      },
    },
  },
  aliases: ['厦门海辰储能科技股份有限公司', 'HiTHIUM'],
  industry: '新能源',
  portals: [
    {
      sourceId: 677,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://app.mokahr.com/campus-recruitment/hithium/70080/#/jobs',
    },
    {
      sourceId: 678,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://app.mokahr.com/social-recruitment/hithium/142605/#/jobs',
    },
  ],
});
