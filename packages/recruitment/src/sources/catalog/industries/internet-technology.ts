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
