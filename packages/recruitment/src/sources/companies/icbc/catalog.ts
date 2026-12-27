import { defineOfficialPortalCompany } from '../../catalog/definitions/official-portal.js';

const root = 'https://job.icbc.com.cn/pc/index.html#/main/';
export const sections = {
  intern: { url: root + 'internship/', code: 'R00303', name: '实习生招聘' },
  campus: { url: root + 'school/', code: 'R00301', name: '校园招聘' },
  social: { url: root + 'social/', code: 'R00302', name: '社会招聘' },
};

/** 三个招聘模块共享职位服务，路由前缀与招聘类型码必须对应。 */
export const companySourceMember = defineOfficialPortalCompany({
  companyId: 884,
  slug: 'icbc',
  name: '工商银行',
  aliases: ['中国工商银行', '中国工商银行股份有限公司', 'ICBC'],
  industry: '银行',
  portals: [
    {
      sourceId: 8841,
      supported: true,
      channel: 'intern',
      recruitmentType: 'campus',
      url: sections.intern.url + 'home/post',
    },
    {
      sourceId: 8842,
      supported: true,
      channel: 'campus',
      recruitmentType: 'campus',
      url: sections.campus.url + 'home/post',
    },
    {
      sourceId: 8843,
      supported: true,
      channel: 'social',
      recruitmentType: 'social',
      url: sections.social.url + 'home/post',
    },
  ],
});
