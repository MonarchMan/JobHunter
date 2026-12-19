import { createMokaCardCompanyRuntime } from '../../shared/moka/cards.js';
import { companySourceMember } from './catalog.js';

/** 官网展开卡片提供职位性质、职责与要求。 */
export const companySourceRuntime = createMokaCardCompanyRuntime(companySourceMember);
