import { createMokaCompanyRuntime } from '../../shared/moka/runtime.js';
import { companySourceMember } from './catalog.js';

/** 当升科技使用公开门户的列表和必需详情。 */
export const companySourceRuntime = createMokaCompanyRuntime(companySourceMember);
