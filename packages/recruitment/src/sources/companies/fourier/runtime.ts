import { createMokaCardCompanyRuntime } from '../../shared/moka/cards.js';
import { companySourceMember } from './catalog.js';

/** 从傅利叶官网按职位性质分流，取完整展开正文。 */
export const companySourceRuntime = createMokaCardCompanyRuntime(companySourceMember);
