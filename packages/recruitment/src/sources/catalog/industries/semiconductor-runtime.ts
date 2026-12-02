import type { IndustrySourceRuntime } from '../runtime.js';
import { semiconductorIndustryPackage } from './semiconductor.js';
import { companySourceRuntime as smic } from '../../companies/smic/runtime.js';
import { companySourceRuntime as ymtc } from '../../companies/ymtc/runtime.js';

/** 半导体运行时与纯目录使用同一公司集合与顺序。 */
export const semiconductorRuntime: IndustrySourceRuntime = {
  manifest: semiconductorIndustryPackage,
  companies: [smic, ymtc],
};
