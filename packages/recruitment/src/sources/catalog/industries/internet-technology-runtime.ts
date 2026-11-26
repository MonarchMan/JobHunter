import type { IndustrySourceRuntime } from '../runtime.js';
import { internetTechnologyIndustryPackage } from './internet-technology.js';
import { companySourceRuntime as company0 } from '../../companies/tencent/runtime.js';
import { companySourceRuntime as company1 } from '../../companies/alibaba/runtime.js';
import { companySourceRuntime as company2 } from '../../companies/baidu/runtime.js';
import { companySourceRuntime as company3 } from '../../companies/bytedance/runtime.js';
import { companySourceRuntime as company4 } from '../../companies/pinduoduo/runtime.js';
import { companySourceRuntime as company5 } from '../../companies/meituan/runtime.js';
import { companySourceRuntime as company6 } from '../../companies/dewu/runtime.js';
import { companySourceRuntime as company7 } from '../../companies/xiaohongshu/runtime.js';
import { companySourceRuntime as company8 } from '../../companies/jd/runtime.js';
import { companySourceRuntime as company9 } from '../../companies/huawei/runtime.js';
import { companySourceRuntime as company10 } from '../../companies/xiaomi/runtime.js';
import { companySourceRuntime as company11 } from '../../companies/vivo/runtime.js';
import { companySourceRuntime as company12 } from '../../companies/oppo/runtime.js';
import { companySourceRuntime as company13 } from '../../companies/qihoo360/runtime.js';
import { companySourceRuntime as company14 } from '../../companies/netease/runtime.js';
import { companySourceRuntime as company15 } from '../../companies/kuaishou/runtime.js';
import { companySourceRuntime as company16 } from '../../companies/bilibili/runtime.js';
import { companySourceRuntime as company17 } from '../../companies/didi/runtime.js';
import { companySourceRuntime as company18 } from '../../companies/ctrip/runtime.js';
import { companySourceRuntime as company19 } from '../../companies/mihoyo/runtime.js';

/** 仅执行进程装配的公司运行时；与行业纯目录逐项校验。 */
export const internetTechnologyRuntime: IndustrySourceRuntime = {
  manifest: internetTechnologyIndustryPackage,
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
