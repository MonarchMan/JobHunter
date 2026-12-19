import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 依照磐松职位性质拆分正式岗位和两类实习。 */
export const companySourceRuntime = createFeishuCompanyRuntime(
  companySourceMember,
  {},
  new Map([
    ['校园招聘', 'campus'],
    ['暑期实习', 'internship'],
    ['日常实习', 'internship'],
  ]),
);
