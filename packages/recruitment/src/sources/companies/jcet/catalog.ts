import type { CompanySourceMember } from '../../catalog/industry-package.js';
import type { FirstPartySourceChannelSeed } from '../../catalog/types.js';
/** 长电各渠道共享固定身份，未核实或不符合来源政策的渠道保持禁用。 */
const company: FirstPartySourceChannelSeed['company'] = {
  id: '018f0000-0000-7000-8000-000000000137',
  slug: 'jcet',
  name: '长电科技',
  aliases: ['长电', 'JCET'],
  industry: '半导体',
  sizeTag: 'large',
};
const campusSupportNote = '未核实官网校招入口；前程无忧校招专题已停止同步，仅保留历史记录。';
/** 公司纯目录不加载 HTML、网络或浏览器运行时。 */
export const companySourceMember: CompanySourceMember = {
  key: 'jcet',
  catalog: [
    {
      company,
      channel: {
        id: '018f0000-0000-7000-8200-000000013701',
        slug: 'jcet-intern',
        type: 'intern',
        enabledByDefault: false,
        supportNote: '官网未核实独立实习分类，暂不启用。',
      },
      sources: [],
    },
    {
      company,
      channel: {
        id: '018f0000-0000-7000-8200-000000013702',
        slug: 'jcet-campus',
        type: 'campus',
        links: {
          // 本届专题未公布统一截止时刻，按项目秋招展示期限撤下。
          '2027-autumn': {
            label: '2027 届秋招网申',
            url: 'https://campus.51job.com/cdkj26/job.html',
            expiresAt: '2027-01-01T00:00:00+08:00',
          },
        },
        enabledByDefault: false,
        supportNote: campusSupportNote,
      },
      sources: [
        // 保留旧来源身份供历史职位与同步运行引用，不再注册采集实现。
        {
          id: '018f0000-0000-7000-8000-000000000514',
          slug: 'jcet-campus',
          adapterKey: 'jcet.campus',
          recruitmentType: 'campus',
          baseUrl: 'https://campus.51job.com/cdkj26/job.html',
          config: {},
          enabledByDefault: false,
          supportStatus: 'blocked',
          supportNote: campusSupportNote,
          coverageRole: 'required',
          defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
        },
      ],
    },
    {
      company,
      channel: {
        id: '018f0000-0000-7000-8200-000000013703',
        slug: 'jcet-social',
        type: 'social',
        enabledByDefault: true,
        supportNote: '用户确认集团官网 SAP 通用入口所有岗位为社招。',
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000515',
          slug: 'jcet-social',
          adapterKey: 'jcet.social',
          recruitmentType: 'social',
          baseUrl: 'https://career15.sapsf.cn/career?company=JCET&career_ns=job_listing_summary',
          config: {},
          enabledByDefault: true,
          supportStatus: 'supported',
          supportNote: '官网核实缺正文的岗位保留 ID 并跳过，报告 missing_official_body 警告。',
          coverageRole: 'required',
          defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
        },
      ],
    },
  ],
};
