import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as company0 } from '../../companies/tencent/catalog.js';
import { companySourceMember as company1 } from '../../companies/alibaba/catalog.js';
import { companySourceMember as company2 } from '../../companies/baidu/catalog.js';
import { companySourceMember as company3 } from '../../companies/bytedance/catalog.js';
import { companySourceMember as company4 } from '../../companies/pinduoduo/catalog.js';
import { companySourceMember as company5 } from '../../companies/meituan/catalog.js';
import { companySourceMember as company6 } from '../../companies/dewu/catalog.js';
import { companySourceMember as company7 } from '../../companies/xiaohongshu/catalog.js';
import { companySourceMember as company8 } from '../../companies/jd/catalog.js';
import { companySourceMember as company9 } from '../../companies/huawei/catalog.js';
import { companySourceMember as company10 } from '../../companies/xiaomi/catalog.js';
import { companySourceMember as company11 } from '../../companies/vivo/catalog.js';
import { companySourceMember as company12 } from '../../companies/oppo/catalog.js';
import { companySourceMember as company13 } from '../../companies/qihoo360/catalog.js';
import { companySourceMember as company14 } from '../../companies/netease/catalog.js';
import { companySourceMember as company15 } from '../../companies/kuaishou/catalog.js';
import { companySourceMember as company16 } from '../../companies/bilibili/catalog.js';
import { companySourceMember as company17 } from '../../companies/didi/catalog.js';
import { companySourceMember as company18 } from '../../companies/ctrip/catalog.js';
import { companySourceMember as company19 } from '../../companies/mihoyo/catalog.js';

/** 默认互联网/科技行业的纯公司组合，保持既有公司顺序。 */
export const internetTechnologyIndustryPackage: IndustrySourcePackage = {
  key: 'internet-technology',
  industry: '互联网/科技',
  version: '0.1.0',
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
    },
    description:
      '互联网与科技行业涵盖在线服务、游戏和智能终端。不同业务里的研发工作各有侧重：在线服务关注系统和数据，游戏团队涉及引擎与图形开发，手机等终端产品则需要软硬件协同。\n\n' +
      '这个来源包把互联网和科技公司的招聘官网汇集在一处，既有腾讯、美团等互联网企业，也有小米、vivo 等消费电子厂商和米哈游等游戏公司。适合已经有目标公司，或想看看同一类岗位在不同行业有哪些机会的人。\n\n' +
      '例如，找研发实习时，可以在「来源」里查看目标公司已接入的实习渠道，选择要同步的来源。同步后到「职位」查看各家公司发布的岗位说明，感兴趣的职位可以沿原始链接回到招聘官网。',
  },
  companies: [
    company0,
    company1,
    company2,
    company3,
    company4,
    company5,
    company6,
    company7,
    company8,
    company9,
    company10,
    company11,
    company12,
    company13,
    company14,
    company15,
    company16,
    company17,
    company18,
    company19,
  ],
};
