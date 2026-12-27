import { telecomDirections } from '../../../domain/job/industries/telecom.js';
import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as h3c } from '../../companies/h3c/catalog.js';
import { companySourceMember as aspire } from '../../companies/aspire/catalog.js';
import { companySourceMember as sunwave } from '../../companies/sunwave/catalog.js';
import { companySourceMember as tfcsz } from '../../companies/tfcsz/catalog.js';
import { companySourceMember as xztechai } from '../../companies/xztechai/catalog.js';
import { companySourceMember as eoptolink } from '../../companies/eoptolink/catalog.js';
import { companySourceMember as haige } from '../../companies/haige/catalog.js';
import { companySourceMember as yealink } from '../../companies/yealink/catalog.js';
import { companySourceMember as cudt } from '../../companies/cudt/catalog.js';
import { companySourceMember as milesight } from '../../companies/milesight/catalog.js';
import { companySourceMember as zte } from '../../companies/zte/catalog.js';
import { companySourceMember as innolight } from '../../companies/innolight/catalog.js';
import { companySourceMember as ruijie } from '../../companies/ruijie/catalog.js';
import { companySourceMember as fiberhome } from '../../companies/fiberhome/catalog.js';
import { companySourceMember as quectel } from '../../companies/quectel/catalog.js';
import { companySourceMember as fibocom } from '../../companies/fibocom/catalog.js';
import { companySourceMember as cmcc } from '../../companies/cmcc/catalog.js';
import { companySourceMember as chinatelecom } from '../../companies/chinatelecom/catalog.js';
import { companySourceMember as unicom } from '../../companies/unicom/catalog.js';

/** 通信行业按企业独立招聘主体组织，运营商子公司仅代表本企业。 */
export const telecomIndustryPackage: IndustrySourcePackage = {
  ...telecomDirections,
  industry: '通信',
  version: '0.1.0',
  enabledByDefault: false,
  extension: {
    media: {
      'industry.telecom': 'tower.svg',
      'company.h3c': 'h3c.png',
      'company.aspire': 'aspire.png',
      'company.sunwave': 'sunwave.png',
      'company.tfcsz': 'tfcsz.png',
      'company.xztechai': 'xztechai.png',
      'company.eoptolink': 'eoptolink.png',
      'company.haige': 'haige.png',
      'company.yealink': 'yealink.png',
      'company.cudt': 'cudt.png',
      'company.milesight': 'milesight.png',
      'company.zte': 'zte.png',
      'company.innolight': 'innolight.png',
      'company.ruijie': 'ruijie.svg',
      'company.fiberhome': 'fiberhome.png',
      'company.quectel': 'quectel.png',
      'company.fibocom': 'fibocom.png',
      'company.cmcc': 'cmcc.png',
      'company.chinatelecom': 'chinatelecom.png',
      'company.unicom': 'unicom.png',
    },
    description:
      '通信行业解决的是如何把声音、图像和数据从一处传到另一处。用手机流量打视频电话时，手机先把声音和画面编码成数据，通过无线信号发给附近的基站。数据再经过运营商网络，沿途可能通过光纤跨越数百公里，最后由对方的设备还原成声音和画面。\n\n' +
      '沿着这条传输路径，可以看到通信企业的分工。器件厂商为基站提供天线，为交换机和路由器提供光模块。设备厂商负责整机和配套软件，运营商负责建设和维护网络。到了应用端，视频会议团队还要处理网络拥堵时画面卡顿、声音断续的问题。\n\n' +
      '通信插件把这些环节涉及的企业招聘汇集起来。你可以找网络设备和光通信器件的研发岗位，也可以查看物联网、视频会议和运营商数字服务团队的机会。\n\n' +
      '## 按做过的实验找岗位\n\n' +
      '- 做过网络编程或抓包分析，可以从通信协议开发入手，关注协议栈实现、报文转发和设备间的互通测试。\n' +
      '- 调试过无线电路，可以搜索「射频」和「天线」，看看岗位侧重收发电路设计、天线仿真，还是整机性能验证。\n' +
      '- 研究过硅光器件，可以按实验内容选择方向。仿真和版图经验更贴近设计岗，搭建测试平台、编写仪器控制程序的经验则适合测试岗。\n\n' +
      '## 在光通信企业中比较研发和测试\n\n' +
      '在「来源」同步新易盛和曦智科技的校招职位，再到「官网职位」同时选中两家公司。先用「光模块」或「硅光」搜索，了解团队做的产品，再查看工作内容。\n\n' +
      '例如，同样写着「测试开发」，有的岗位需要用仪器测量器件性能，有的负责把测试流程做成自动化软件。可以对照岗位列出的实验设备和编程要求判断侧重点。',
  },
  companies: [
    h3c,
    aspire,
    sunwave,
    tfcsz,
    xztechai,
    eoptolink,
    haige,
    yealink,
    cudt,
    milesight,
    zte,
    innolight,
    ruijie,
    fiberhome,
    quectel,
    fibocom,
    cmcc,
    chinatelecom,
    unicom,
  ],
};
