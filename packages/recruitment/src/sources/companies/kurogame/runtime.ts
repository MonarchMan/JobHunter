import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 库洛不返回 recruit_type，校园站仅按明确核实的招聘项目分流，新增项目需再核实。 */
export const companySourceRuntime = createFeishuCompanyRuntime(
  companySourceMember,
  { social: 'social' },
  new Map([
    ['日常实习生招聘', 'internship'],
    ['2027届秋季校园招聘', 'campus'],
  ]),
);
