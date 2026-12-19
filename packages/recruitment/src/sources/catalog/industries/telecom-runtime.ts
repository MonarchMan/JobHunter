import type { IndustrySourceRuntime } from '../runtime.js';
import { telecomIndustryPackage } from './telecom.js';
import { companySourceRuntime as h3c } from '../../companies/h3c/runtime.js';
import { companySourceRuntime as aspire } from '../../companies/aspire/runtime.js';
import { companySourceRuntime as sunwave } from '../../companies/sunwave/runtime.js';
import { companySourceRuntime as tfcsz } from '../../companies/tfcsz/runtime.js';
import { companySourceRuntime as xztechai } from '../../companies/xztechai/runtime.js';
import { companySourceRuntime as eoptolink } from '../../companies/eoptolink/runtime.js';
import { companySourceRuntime as haige } from '../../companies/haige/runtime.js';
import { companySourceRuntime as yealink } from '../../companies/yealink/runtime.js';
import { companySourceRuntime as cudt } from '../../companies/cudt/runtime.js';
import { companySourceRuntime as milesight } from '../../companies/milesight/runtime.js';

/** 按通信行业清单顺序注册公开招聘适配器。 */
export const telecomRuntime: IndustrySourceRuntime = {
  manifest: telecomIndustryPackage,
  companies: [h3c, aspire, sunwave, tfcsz, xztechai, eoptolink, haige, yealink, cudt, milesight],
};
