import type { IndustrySourceRuntime } from '../runtime.js';
import { quantSecuritiesIndustryPackage } from './quant-securities.js';
import { companySourceRuntime as quantpi } from '../../companies/quantpi/runtime.js';
import { companySourceRuntime as pine } from '../../companies/pine/runtime.js';
import { companySourceRuntime as galaxyderivatives } from '../../companies/galaxyderivatives/runtime.js';
import { companySourceRuntime as qianxiang } from '../../companies/qianxiang/runtime.js';
import { companySourceRuntime as yanfu } from '../../companies/yanfu/runtime.js';
import { companySourceRuntime as csc108 } from '../../companies/csc108/runtime.js';
import { companySourceRuntime as dwzq } from '../../companies/dwzq/runtime.js';
import { companySourceRuntime as nesc } from '../../companies/nesc/runtime.js';
import { companySourceRuntime as foundersc } from '../../companies/foundersc/runtime.js';
import { companySourceRuntime as ebscn } from '../../companies/ebscn/runtime.js';
import { companySourceRuntime as guosen } from '../../companies/guosen/runtime.js';
import { companySourceRuntime as cicc } from '../../companies/cicc/runtime.js';

/** 按量化与证券清单顺序装配执行入口。 */
export const quantSecuritiesRuntime: IndustrySourceRuntime = {
  manifest: quantSecuritiesIndustryPackage,
  companies: [
    quantpi,
    pine,
    galaxyderivatives,
    qianxiang,
    yanfu,
    csc108,
    dwzq,
    nesc,
    foundersc,
    ebscn,
    guosen,
    cicc,
  ],
};
