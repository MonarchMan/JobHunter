import { createXymCampusRuntime } from '../../shared/official-portal/xym.js';
import { companySourceMember } from './catalog.js';

/** 校招二维码所指向的清陶校园网申项目，详情的投递项目需一致。 */
export const companySourceRuntime = createXymCampusRuntime(companySourceMember, '9584734');
