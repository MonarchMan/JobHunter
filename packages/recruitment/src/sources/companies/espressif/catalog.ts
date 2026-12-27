import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';
import type { ChannelLinks } from '../../catalog/channel-link.js';

const search = 'https://www.espressif.com/zh-hans/join-us/job-search?';
const verification = '官网要求人机验证，暂不自动同步。';

/** 使用官网导航发布的完整项目组合，不沿用访问者的关键词和城市。链接于复核期限后隐藏。 */
function listing(label: string, ids: readonly number[]): ChannelLinks {
  const query = new URLSearchParams();
  ids.forEach((id, index) => {
    query.set('field_job_classification_tid[' + String(index) + ']', String(id));
  });
  return {
    'public-list': {
      label,
      url: search + query.toString(),
      expiresAt: '2027-07-01T00:00:00+08:00',
    },
  };
}

/** 乐鑫招聘列表会转到人机验证，未通过完整验收的入口只提供官网链接。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 857,
  slug: 'espressif',
  name: '乐鑫科技',
  aliases: ['Espressif Systems', 'Espressif', '乐鑫信息科技（上海）股份有限公司'],
  industry: '半导体',
  portals: [],
  unavailable: { intern: verification, campus: verification, social: verification },
  links: {
    intern: listing('实习招聘职位', [2569, 2571, 2567]),
    campus: listing('校园招聘职位', [2575, 2577, 2573]),
    social: listing('社会招聘职位', [2579]),
  },
});
