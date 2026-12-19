import { createMokaCardCompanyRuntime } from '../../shared/moka/cards.js';
import { companySourceMember } from './catalog.js';

/** 鹰角社招取完整展开卡片，校园投递提示不能当正文，缺展开区时核对独立详情。 */
export const companySourceRuntime = createMokaCardCompanyRuntime(companySourceMember);
