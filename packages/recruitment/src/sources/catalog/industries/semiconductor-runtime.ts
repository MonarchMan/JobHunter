import type { IndustrySourceRuntime } from '../runtime.js';
import { semiconductorIndustryPackage } from './semiconductor.js';
import { companySourceRuntime as smic } from '../../companies/smic/runtime.js';
import { companySourceRuntime as ymtc } from '../../companies/ymtc/runtime.js';
import { companySourceRuntime as huahong } from '../../companies/huahong/runtime.js';
import { companySourceRuntime as amec } from '../../companies/amec/runtime.js';
import { companySourceRuntime as jcet } from '../../companies/jcet/runtime.js';
import { companySourceRuntime as unisoc } from '../../companies/unisoc/runtime.js';
import { companySourceRuntime as omnivision } from '../../companies/omnivision/runtime.js';
import { companySourceRuntime as montage } from '../../companies/montage/runtime.js';
import { companySourceRuntime as hygon } from '../../companies/hygon/runtime.js';
import { companySourceRuntime as cambricon } from '../../companies/cambricon/runtime.js';

/** 半导体运行时与纯目录使用同一公司集合与顺序。 */
export const semiconductorRuntime: IndustrySourceRuntime = {
  manifest: semiconductorIndustryPackage,
  companies: [smic, ymtc, huahong, amec, jcet, unisoc, omnivision, montage, hygon, cambricon],
};
