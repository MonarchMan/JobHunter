import type { IndustrySourceRuntime } from '../runtime.js';
import { fintechIndustryPackage } from './fintech.js';
import { companySourceRuntime as eastmoney } from '../../companies/eastmoney/runtime.js';
import { companySourceRuntime as youcash } from '../../companies/youcash/runtime.js';
import { companySourceRuntime as waterdrop } from '../../companies/waterdrop/runtime.js';
import { companySourceRuntime as tigertech } from '../../companies/tigertech/runtime.js';
import { companySourceRuntime as yusys } from '../../companies/yusys/runtime.js';
import { companySourceRuntime as csii } from '../../companies/csii/runtime.js';
import { companySourceRuntime as duxiaoman } from '../../companies/duxiaoman/runtime.js';
import { companySourceRuntime as lianlian } from '../../companies/lianlian/runtime.js';
import { companySourceRuntime as ths } from '../../companies/ths/runtime.js';
import { companySourceRuntime as lexin } from '../../companies/lexin/runtime.js';

/** 按金融科技清单装配官网适配器。 */
export const fintechRuntime: IndustrySourceRuntime = {
  manifest: fintechIndustryPackage,
  companies: [
    eastmoney,
    youcash,
    waterdrop,
    tigertech,
    yusys,
    csii,
    duxiaoman,
    lianlian,
    ths,
    lexin,
  ],
};
