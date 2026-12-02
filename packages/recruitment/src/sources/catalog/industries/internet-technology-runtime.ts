import type { IndustrySourceRuntime } from '../runtime.js';
import { internetTechnologyIndustryPackage } from './internet-technology.js';
import { companySourceRuntime as tencent } from '../../companies/tencent/runtime.js';
import { companySourceRuntime as alibaba } from '../../companies/alibaba/runtime.js';
import { companySourceRuntime as baidu } from '../../companies/baidu/runtime.js';
import { companySourceRuntime as bytedance } from '../../companies/bytedance/runtime.js';
import { companySourceRuntime as pinduoduo } from '../../companies/pinduoduo/runtime.js';
import { companySourceRuntime as meituan } from '../../companies/meituan/runtime.js';
import { companySourceRuntime as dewu } from '../../companies/dewu/runtime.js';
import { companySourceRuntime as xiaohongshu } from '../../companies/xiaohongshu/runtime.js';
import { companySourceRuntime as jd } from '../../companies/jd/runtime.js';
import { companySourceRuntime as huawei } from '../../companies/huawei/runtime.js';
import { companySourceRuntime as xiaomi } from '../../companies/xiaomi/runtime.js';
import { companySourceRuntime as vivo } from '../../companies/vivo/runtime.js';
import { companySourceRuntime as oppo } from '../../companies/oppo/runtime.js';
import { companySourceRuntime as qihoo360 } from '../../companies/qihoo360/runtime.js';
import { companySourceRuntime as netease } from '../../companies/netease/runtime.js';
import { companySourceRuntime as kuaishou } from '../../companies/kuaishou/runtime.js';
import { companySourceRuntime as bilibili } from '../../companies/bilibili/runtime.js';
import { companySourceRuntime as didi } from '../../companies/didi/runtime.js';
import { companySourceRuntime as ctrip } from '../../companies/ctrip/runtime.js';
import { companySourceRuntime as mihoyo } from '../../companies/mihoyo/runtime.js';

/** 仅执行进程装配的公司运行时；与行业纯目录逐项校验。 */
export const internetTechnologyRuntime: IndustrySourceRuntime = {
  manifest: internetTechnologyIndustryPackage,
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
  ],
};
