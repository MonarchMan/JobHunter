import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 同时识别校招实习和社招实习，保留原分区详情链接。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember);
