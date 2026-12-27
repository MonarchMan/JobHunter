import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const limited = '官网限制连续访问，暂不自动同步。';

/** 中国区职位与申请站均限制连续访问，仅提供经核实的公开入口。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 859,
  slug: 'nvidia',
  name: '英伟达',
  aliases: ['NVIDIA', 'NVIDIA Corporation', '英伟达半导体科技（上海）有限公司'],
  industry: '半导体',
  portals: [],
  unavailable: { intern: limited, campus: '官网暂未核实独立的应届生分区。', social: limited },
  links: {
    // 官方公众号要求验证，保留东华大学公开转发的同一招聘公告。
    intern: {
      'spring-2027': {
        label: '2027 春季实习生招聘',
        url: 'https://ejob.dhu.edu.cn/single/2026/10/29/2610291502239232077119111514160682210002.html',
        expiresAt: '2027-04-01T00:00:00+08:00',
      },
    },
    campus: {
      university: {
        label: '大学招聘和早期人才计划',
        url: 'https://www.nvidia.cn/about-nvidia/careers/university-recruiting/',
        expiresAt: '2027-07-01T00:00:00+08:00',
      },
    },
    social: {
      'china-careers': {
        label: '中国区招聘职位',
        url: 'https://jobs.nvidia.com/careers?location=China',
        expiresAt: '2027-07-01T00:00:00+08:00',
      },
    },
  },
});
