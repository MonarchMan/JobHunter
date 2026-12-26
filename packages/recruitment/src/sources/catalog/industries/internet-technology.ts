import { internetTechnologyDirections } from '../../../domain/job/industries/internet-technology.js';
import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as tencent } from '../../companies/tencent/catalog.js';
import { companySourceMember as alibaba } from '../../companies/alibaba/catalog.js';
import { companySourceMember as baidu } from '../../companies/baidu/catalog.js';
import { companySourceMember as bytedance } from '../../companies/bytedance/catalog.js';
import { companySourceMember as pinduoduo } from '../../companies/pinduoduo/catalog.js';
import { companySourceMember as meituan } from '../../companies/meituan/catalog.js';
import { companySourceMember as dewu } from '../../companies/dewu/catalog.js';
import { companySourceMember as xiaohongshu } from '../../companies/xiaohongshu/catalog.js';
import { companySourceMember as jd } from '../../companies/jd/catalog.js';
import { companySourceMember as huawei } from '../../companies/huawei/catalog.js';
import { companySourceMember as xiaomi } from '../../companies/xiaomi/catalog.js';
import { companySourceMember as vivo } from '../../companies/vivo/catalog.js';
import { companySourceMember as oppo } from '../../companies/oppo/catalog.js';
import { companySourceMember as qihoo360 } from '../../companies/qihoo360/catalog.js';
import { companySourceMember as netease } from '../../companies/netease/catalog.js';
import { companySourceMember as kuaishou } from '../../companies/kuaishou/catalog.js';
import { companySourceMember as bilibili } from '../../companies/bilibili/catalog.js';
import { companySourceMember as didi } from '../../companies/didi/catalog.js';
import { companySourceMember as ctrip } from '../../companies/ctrip/catalog.js';
import { companySourceMember as mihoyo } from '../../companies/mihoyo/catalog.js';
import { companySourceMember as honor } from '../../companies/honor/catalog.js';
import { companySourceMember as lenovo } from '../../companies/lenovo/catalog.js';
import { companySourceMember as transsion } from '../../companies/transsion/catalog.js';

/** 默认互联网/科技行业的纯公司组合，保持既有公司顺序。 */
export const internetTechnologyIndustryPackage: IndustrySourcePackage = {
  ...internetTechnologyDirections,
  industry: '互联网/科技',
  version: '0.2.1',
  extension: {
    media: {
      'industry.internet-technology': 'technology.svg',
      'company.tencent': 'tencent.svg',
      'company.alibaba': 'alibaba.svg',
      'company.baidu': 'baidu.png',
      'company.bytedance': 'bytedance.svg',
      'company.pinduoduo': 'pinduoduo.png',
      'company.meituan': 'meituan.png',
      'company.dewu': 'dewu.png',
      'company.xiaohongshu': 'xiaohongshu.ico',
      'company.jd': 'jd.png',
      'company.huawei': 'huawei.png',
      'company.xiaomi': 'xiaomi.ico',
      'company.vivo': 'vivo.svg',
      'company.oppo': 'oppo.svg',
      'company.qihoo360': 'qihoo360.png',
      'company.netease': 'netease.svg',
      'company.kuaishou': 'kuaishou.ico',
      'company.bilibili': 'bilibili.ico',
      'company.didi': 'didi.ico',
      'company.ctrip': 'ctrip.ico',
      'company.mihoyo': 'mihoyo.ico',
      'company.honor': 'honor.svg',
      'company.lenovo': 'lenovo.svg',
      'company.transsion': 'transsion.svg',
    },
    description:
      '互联网把分布在各地的计算机网络连接起来，让不同设备能按共同的规则交换信息。早期的门户网站把新闻、搜索和邮箱等服务集中在网页上。随着智能手机普及，应用可以结合定位、相机和移动网络，把线上服务带到出行、购物和日常交流中。\n\n' +
      '以网约车为例，乘客在地图上选定上车点，手机应用把请求发给平台，后台系统再结合附近车辆的位置安排接驾。一次叫车既依赖手机定位和网络连接，也需要地图服务、调度算法和司机端软件协同工作。这些技术分布在终端厂商和互联网服务商的不同团队里。\n\n' +
      '互联网/科技插件汇集了内容社区、电商、本地生活、游戏和智能终端企业的官网职位。你可以围绕同一项技能跨公司找工作，也可以从熟悉的产品出发了解研发、测试和运营的分工。\n\n' +
      '## 按产品场景找职位\n\n' +
      '- 在短视频和直播团队，改善播放流畅度和画质属于「视频编解码」岗位的工作，策划选题、分析用户反馈则更贴近「内容运营」。\n' +
      '- 想做电商或本地生活服务的后端开发，可以分别搜索「订单」「支付」「配送」，对比京东、美团等公司的业务系统和技术要求。\n' +
      '- 手机和电脑研发团队需要把硬件功能交给操作系统和应用调用。喜欢底层编程，可以关注「驱动开发」。喜欢摄影，可以从影像硬件和画质开发入手。\n\n' +
      '## 对比手机厂商的影像岗位\n\n' +
      '从「来源」同步小米、vivo、荣耀等公司的招聘渠道，在「官网职位」的「公司」筛选中同时选中这几家，输入关键词「影像」。再按地点和招聘类别缩小范围。\n\n' +
      '打开职位详情时，留意工作对象是镜头和传感器、夜景成像和色彩调校，还是不同机型的画质测评。',
  },
  companies: [
    tencent,
    alibaba,
    baidu,
    bytedance,
    pinduoduo,
    meituan,
    dewu,
    xiaohongshu,
    jd,
    huawei,
    xiaomi,
    vivo,
    oppo,
    qihoo360,
    netease,
    kuaishou,
    bilibili,
    didi,
    ctrip,
    mihoyo,
    honor,
    lenovo,
    transsion,
  ],
};
