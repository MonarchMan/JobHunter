import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 正泰新能源的招聘入口核实结果，来源页按渠道呈现。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 285,
  slug: 'chint-energy',
  // 集团校招按公司投递，详情再次核对完整的招聘法人。
  protocol: { kind: 'moka', employer: '浙江正泰新能源开发有限公司' },
  name: '正泰新能源',
  links: {
    intern: {
      'intern-2027': {
        label: '2027 届实习生网申',
        url: 'https://www.zhaopin.com/jobdetail/CC437597010J40890999813.htm',
        expiresAt: '2027-01-01T00:00:00+08:00',
      },
    },
  },
  aliases: ['浙江正泰新能源开发有限公司'],
  industry: '新能源',
  portals: [
    {
      sourceId: 682,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://campus.chint.com/campus-recruitment/chint/40745/#/jobs?department%5B0%5D=743078',
    },
    {
      sourceId: 683,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://social.chint.com/social-recruitment/chint/40744/#/jobs?department%5B0%5D=743078',
    },
  ],
  unavailable: {
    intern: '集团校园招聘按企业展示岗位，未见该主体的独立实习分区。',
  },
});
