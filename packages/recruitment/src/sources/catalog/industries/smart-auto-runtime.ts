import type { IndustrySourceRuntime } from '../runtime.js';
import { smartAutoIndustryPackage } from './smart-auto.js';
import { companySourceRuntime as byd } from '../../companies/byd/runtime.js';
import { companySourceRuntime as nio } from '../../companies/nio/runtime.js';
import { companySourceRuntime as xpeng } from '../../companies/xpeng/runtime.js';
import { companySourceRuntime as lixiang } from '../../companies/lixiang/runtime.js';
import { companySourceRuntime as momenta } from '../../companies/momenta/runtime.js';
import { companySourceRuntime as horizon } from '../../companies/horizon/runtime.js';

/** 智能汽车行业运行时与纯清单使用相同成员顺序。 */
export const smartAutoRuntime: IndustrySourceRuntime = {
  manifest: smartAutoIndustryPackage,
  companies: [byd, nio, xpeng, lixiang, momenta, horizon],
};
