import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 度小满官网指向独立的 2027 校园招聘。社招列表混有实习且未公开职位性质。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 410,
  slug: 'duxiaoman',
  // 度小满校园官网缺少 recruit_type，仅在已核实独立校招分区时回退。
  protocol: { kind: 'feishu', direction: 'functionCategory', fallback: { campus: 'campus' } },
  name: '度小满',
  aliases: ['度小满金融'],
  industry: '金融科技',
  portals: [
    {
      sourceId: 1430,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://duxiaoman.jobs.feishu.cn/051736/position/list',
    },
  ],
  // 未公布统一截止时间，混合入口仅展示至本届校招季末。
  links: {
    social: {
      'public-list': {
        label: '社招与实习职位',
        url: 'https://duxiaoman.jobs.feishu.cn/index/position/list',
        expiresAt: '2027-07-01T00:00:00+08:00',
      },
    },
    intern: {
      'public-list': {
        label: '社招与实习职位',
        url: 'https://duxiaoman.jobs.feishu.cn/index/position/list',
        expiresAt: '2027-07-01T00:00:00+08:00',
      },
    },
  },
});
