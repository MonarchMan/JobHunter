import { createMokaCardCompanyRuntime } from '../../shared/moka/cards.js';
import { companySourceMember } from './catalog.js';

/** 阶跃星辰标题栏公开职位性质与地点，展开卡片和独立详情正文相同。 */
export const companySourceRuntime = createMokaCardCompanyRuntime(companySourceMember);
