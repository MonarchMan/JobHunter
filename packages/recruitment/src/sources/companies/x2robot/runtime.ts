import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 自变量校园站不返回 recruit_type，严格按官网项目分流，不以职位标题猜测。 */
export const companySourceRuntime = createFeishuCompanyRuntime(
  companySourceMember,
  {},
  new Map([
    ['实习生招聘', 'internship'],
    ['暑期实习招聘', 'internship'],
    ['26届校园招聘', 'campus'],
    ['27届校园招聘', 'campus'],
  ]),
);
