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
      'company.tencent': 'tencent.png',
      'company.alibaba': 'alibaba.png',
      'company.baidu': 'baidu.png',
      'company.bytedance': 'bytedance.svg',
      'company.pinduoduo': 'pinduoduo.png',
      'company.meituan': 'meituan.png',
      'company.dewu': 'dewu.png',
      'company.xiaohongshu': 'xiaohongshu.ico',
      'company.jd': 'jd.ico',
      'company.huawei': 'huawei.png',
      'company.xiaomi': 'xiaomi.ico',
      'company.vivo': 'vivo.png',
      'company.oppo': 'oppo.svg',
      'company.qihoo360': 'qihoo360.png',
      'company.netease': 'netease.ico',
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
      '互联网与科技行业涵盖在线服务、游戏和智能终端。不同业务里的研发工作各有侧重：在线服务关注系统和数据，游戏团队涉及引擎与图形开发，手机等终端产品则需要软硬件协同。\n\n' +
      '这里汇集了腾讯、美团等互联网企业和米哈游等游戏公司的招聘官网。关注手机和电脑研发时，也可以查看小米、vivo、荣耀、联想和传音的岗位。\n\n' +
      '例如，找研发实习时，可以在「来源」里查看目标公司已接入的实习渠道，选择要同步的来源。同步后到「职位」查看各家公司发布的岗位说明，感兴趣的职位可以沿原始链接回到招聘官网。',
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
