import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';
import type { CompanySourceMember } from '../../catalog/industry-package.js';

export const campusEntry = 'https://xy.liepin.com/kws/';
export const campusRate = { requestsPerMinute: 12, burst: 1 };

/** 集团人才发展页指向此社招门户。旧 HR 站和另一个 Moka 导航重复列出相同职位。 */
const member = defineOfficialPortalCompany({
  companyId: 820,
  slug: 'ecovacs',
  name: '科沃斯',
  aliases: ['ECOVACS', '科沃斯机器人', '科沃斯机器人股份有限公司'],
  industry: '智能制造',
  portals: [
    {
      sourceId: 8201,
      channel: 'campus',
      recruitmentType: 'campus',
      url: campusEntry,
      supported: true,
    },
    {
      sourceId: 8202,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://app.mokahr.com/social-recruitment/ecovacs/102402/#/jobs',
    },
  ],
});

/** 公开校招专题每次请求至少间隔五秒，社招使用已有 Moka 限速。 */
export const companySourceMember: CompanySourceMember = {
  ...member,
  catalog: member.catalog.map((entry) =>
    entry.channel.type === 'campus'
      ? { ...entry, sources: entry.sources.map((s) => ({ ...s, defaultRateLimit: campusRate })) }
      : entry,
  ),
};
