import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 深言按校园正式和社招全职性质分流。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
