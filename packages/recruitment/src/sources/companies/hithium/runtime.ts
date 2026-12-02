import { createMokaCompanyRuntime } from '../../shared/moka/runtime.js';
import { companySourceMember } from './catalog.js';

/** 使用海辰储能各分区的公开网页作为职位来源。 */
export const companySourceRuntime = createMokaCompanyRuntime(companySourceMember);
