import { createMokaCardCompanyRuntime } from '../../shared/moka/cards.js';
import { companySourceMember } from './catalog.js';

/** 智谱官网的职位性质明确区分实习和正式。 */
export const companySourceRuntime = createMokaCardCompanyRuntime(companySourceMember);
