import { createMokaCardCompanyRuntime } from '../../shared/moka/cards.js';
import { companySourceMember } from './catalog.js';

/** 乐信标题栏含职位性质，展开正文已同独立详情对照。 */
export const companySourceRuntime = createMokaCardCompanyRuntime(companySourceMember);
