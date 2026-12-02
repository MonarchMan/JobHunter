import type { CompanySourceMember } from '../../catalog/industry-package.js';
import type { FirstPartySourceChannelSeed } from '../../catalog/types.js';
/** 华虹集团的稳定身份，各招聘渠道共用；目录不加载网络或浏览器。 */
const company: FirstPartySourceChannelSeed['company'] = {
  id: '018f0000-0000-7000-8000-000000000135',
  slug: 'huahong',
  name: '华虹集团',
  aliases: ['华虹', 'Hua Hong'],
  industry: '半导体',
  sizeTag: 'large',
};
/** 已核实来源与未核实渠道严格区分，不把未知分类伪装成完整空列表。 */
export const companySourceMember: CompanySourceMember = {
  key: 'huahong',
  catalog: [
    {
      company,
      channel: {
        id: '018f0000-0000-7000-8200-000000013501',
        slug: 'huahong-intern',
        type: 'intern',
        enabledByDefault: false,
        supportNote: '集团官网未核实独立实习分类，暂不启用。',
      },
      sources: [],
    },
    {
      company,
      channel: {
        id: '018f0000-0000-7000-8200-000000013502',
        slug: 'huahong-campus',
        type: 'campus',
        enabledByDefault: true,
        supportNote: null,
      },
      sources: [
        {
          id: '018f0000-0000-7000-8000-000000000508',
          slug: 'huahong-campus',
          adapterKey: 'huahong.campus',
          recruitmentType: 'campus',
          baseUrl: 'https://app.mokahr.com/campus-recruitment/huahong/78009#/jobs',
          config: {},
          enabledByDefault: true,
          supportStatus: 'supported',
          supportNote: null,
          coverageRole: 'required',
          defaultRateLimit: { requestsPerMinute: 60, burst: 1 },
        },
      ],
    },
    {
      company,
      channel: {
        id: '018f0000-0000-7000-8200-000000013503',
        slug: 'huahong-social',
        type: 'social',
        enabledByDefault: false,
        supportNote: '集团社会招聘栏目当前为空，成员企业社会招聘覆盖待核实，暂不启用。',
      },
      sources: [],
    },
  ],
};
