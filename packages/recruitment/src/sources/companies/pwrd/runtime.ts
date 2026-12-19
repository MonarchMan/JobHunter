import { createMokaCardCompanyRuntime } from '../../shared/moka/cards.js';
import { companySourceMember } from './catalog.js';

/** 按完美世界职位性质核对校园和社会分区。 */
export const companySourceRuntime = createMokaCardCompanyRuntime(companySourceMember);
