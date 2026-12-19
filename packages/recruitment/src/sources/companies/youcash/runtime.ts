import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 按中邮消费金融官方招聘性质分流。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
