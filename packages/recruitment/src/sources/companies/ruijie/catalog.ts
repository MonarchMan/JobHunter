import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

/** 星辰计划与普通校园招聘有各自的职位列表，两者必须分别完成覆盖核对。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 873,
  slug: 'ruijie',
  name: '锐捷网络',
  aliases: ['锐捷网络股份有限公司', 'Ruijie Networks'],
  industry: '通信',
  protocol: { kind: 'moka-jobs' },
  // 官网声明不走校招，合作方式包括项目实习、课题共创和技术交流，仅保留本届入口。
  links: {
    intern: {
      'star-cooperation': {
        label: '星辰计划在校生合作',
        url: 'https://app.mokahr.com/campus-recruitment/ruijie/188133#/job/61a036e2-8dd2-4c67-9d5e-c0b18bdfe610',
        expiresAt: '2027-07-01T00:00:00+08:00',
      },
    },
  },
  portals: [
    {
      sourceId: 8731,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: 'https://app.mokahr.com/campus-recruitment/ruijie/136206#/jobs',
    },
    {
      sourceId: 8732,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      partition: 'star',
      url: 'https://app.mokahr.com/campus-recruitment/ruijie/188133#/jobs',
    },
    {
      sourceId: 8733,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: 'https://app.mokahr.com/apply/ruijie/26518#/jobs',
    },
  ],
});
