import { createMokaCardCompanyRuntime } from '../../shared/moka/cards.js';
import { companySourceMember } from './catalog.js';

/** 读取银河通用官方展开卡片，按职位性质区分应届与实习。 */
export const companySourceRuntime = createMokaCardCompanyRuntime(companySourceMember);
