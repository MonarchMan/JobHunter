import type { IndustrySourceRuntime } from '../runtime.js';
import { artificialIntelligenceIndustryPackage } from './artificial-intelligence.js';
import { companySourceRuntime as baichuan } from '../../companies/baichuan/runtime.js';
import { companySourceRuntime as infinigence } from '../../companies/infinigence/runtime.js';
import { companySourceRuntime as modelbest } from '../../companies/modelbest/runtime.js';
import { companySourceRuntime as minimax } from '../../companies/minimax/runtime.js';
import { companySourceRuntime as dptechnology } from '../../companies/dptechnology/runtime.js';
import { companySourceRuntime as sensetime } from '../../companies/sensetime/runtime.js';
import { companySourceRuntime as lingyi } from '../../companies/lingyi/runtime.js';
import { companySourceRuntime as moonshot } from '../../companies/moonshot/runtime.js';
import { companySourceRuntime as stepfun } from '../../companies/stepfun/runtime.js';
import { companySourceRuntime as deepseek } from '../../companies/deepseek/runtime.js';
import { companySourceRuntime as zhipu } from '../../companies/zhipu/runtime.js';
import { companySourceRuntime as aisphere } from '../../companies/aisphere/runtime.js';
import { companySourceRuntime as shengshu } from '../../companies/shengshu/runtime.js';
import { companySourceRuntime as deeplang } from '../../companies/deeplang/runtime.js';
import { companySourceRuntime as mobvoi } from '../../companies/mobvoi/runtime.js';

/** 按人工智能清单顺序装配官网适配器。 */
export const artificialIntelligenceRuntime: IndustrySourceRuntime = {
  manifest: artificialIntelligenceIndustryPackage,
  companies: [
    baichuan,
    infinigence,
    modelbest,
    minimax,
    dptechnology,
    sensetime,
    lingyi,
    moonshot,
    stepfun,
    deepseek,
    zhipu,
    aisphere,
    shengshu,
    deeplang,
    mobvoi,
  ],
};
