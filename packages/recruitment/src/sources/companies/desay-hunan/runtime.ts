import { createXymCampusRuntime } from '../../shared/official-portal/xym.js';
import { companySourceMember } from './catalog.js';

/** 高校简章的企业网申项目仍明确发布职位列表及空职位状态。 */
export const companySourceRuntime = createXymCampusRuntime(companySourceMember, '8063104');
