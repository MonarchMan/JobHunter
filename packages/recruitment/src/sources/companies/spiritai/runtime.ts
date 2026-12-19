import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 共用校园入口时不按门户回退，缺少招聘性质的记录不能归入两个渠道。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
