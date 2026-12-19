import { createMokaCardCompanyRuntime } from '../../shared/moka/cards.js';
import { companySourceMember } from './catalog.js';

/** 月之暗面使用官方卡片的独立职位性质，忽略名称中的招聘类型词。 */
export const companySourceRuntime = createMokaCardCompanyRuntime(companySourceMember);
