import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 鹰角官网指向的同租户校招和社招站点，两个站点均有明确实习记录。 */
const campus = 'https://app.mokahr.com/campus-recruitment/hypergryph/26326/#/jobs';
const social = 'https://app.mokahr.com/social-recruitment/hypergryph/26325/#/jobs';

/** 以职位性质区分实习与正式员工，实习需完成两个分区才有全量覆盖。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 508,
  slug: 'hypergryph',
  // 鹰角社招取完整展开卡片，校园投递提示不能当正文，缺展开区时核对独立详情。
  protocol: { kind: 'moka-card' },
  name: '鹰角网络',
  aliases: ['Hypergryph', '上海鹰角网络科技有限公司'],
  industry: '游戏',
  portals: [
    { sourceId: 1820, supported: true, channel: 'intern', recruitmentType: 'campus', url: campus },
    {
      sourceId: 1821,
      supported: true,
      channel: 'intern',
      recruitmentType: 'social',
      partition: 'social',
      url: social,
    },
    { sourceId: 1822, supported: true, channel: 'campus', recruitmentType: 'campus', url: campus },
    { sourceId: 1823, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
