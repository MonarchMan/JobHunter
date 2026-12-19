import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 集团官网按业务部门链接到同一社招站，统一读取以避免各部门重复采集。 */
const social = 'https://app.mokahr.com/social-recruitment/pwrd/142341/#/jobs';

/** 完美世界实习来自独立实习生招聘和社招两处，正式校招使用独立的校园门户。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 509,
  slug: 'pwrd',
  protocol: { kind: 'moka-card' },
  name: '完美世界',
  aliases: ['Perfect World'],
  industry: '游戏',
  portals: [
    {
      sourceId: 1824,
      supported: true,
      channel: 'intern',
      recruitmentType: 'campus',
      url: 'https://app.mokahr.com/campus-recruitment/pwrd/150080/#/jobs',
    },
    {
      sourceId: 1839,
      supported: true,
      channel: 'intern',
      recruitmentType: 'social',
      partition: 'social',
      url: social,
    },
    {
      sourceId: 1825,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://app.mokahr.com/campus-recruitment/pwrd/172467/#/jobs',
    },
    { sourceId: 1840, supported: true, channel: 'social', recruitmentType: 'social', url: social },
  ],
});
