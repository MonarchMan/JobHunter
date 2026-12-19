import type { IndustrySourceRuntime } from '../runtime.js';
import { bankingIndustryPackage } from './banking.js';
import { companySourceRuntime as bankofbeijing } from '../../companies/bankofbeijing/runtime.js';
import { companySourceRuntime as mintai } from '../../companies/mintai/runtime.js';
import { companySourceRuntime as ghbank } from '../../companies/ghbank/runtime.js';
import { companySourceRuntime as smbccn } from '../../companies/smbccn/runtime.js';
import { companySourceRuntime as czcb } from '../../companies/czcb/runtime.js';
import { companySourceRuntime as hxb } from '../../companies/hxb/runtime.js';
import { companySourceRuntime as citiccard } from '../../companies/citiccard/runtime.js';
import { companySourceRuntime as gzcb } from '../../companies/gzcb/runtime.js';
import { companySourceRuntime as tzbank } from '../../companies/tzbank/runtime.js';
import { companySourceRuntime as fjhxbank } from '../../companies/fjhxbank/runtime.js';
import { companySourceRuntime as bolz } from '../../companies/bolz/runtime.js';
import { companySourceRuntime as zzbank } from '../../companies/zzbank/runtime.js';
import { companySourceRuntime as szrcb } from '../../companies/szrcb/runtime.js';

/** 按银行行业清单顺序装配真实招聘门户。 */
export const bankingRuntime: IndustrySourceRuntime = {
  manifest: bankingIndustryPackage,
  companies: [
    bankofbeijing,
    mintai,
    ghbank,
    smbccn,
    czcb,
    hxb,
    citiccard,
    gzcb,
    tzbank,
    fjhxbank,
    bolz,
    zzbank,
    szrcb,
  ],
};
