import { createDayeeRuntime } from '../../shared/dayee/runtime.js';
import { companySourceMember } from './catalog.js';

/** 注册郑州银行校招和社招来源。 */
export const companySourceRuntime = createDayeeRuntime(companySourceMember);
