import { createDayeeRuntime } from '../../shared/dayee/runtime.js';
import { companySourceMember, site } from './catalog.js';

/** 注册中信银行信用卡中心的校招和社招来源。 */
export const companySourceRuntime = createDayeeRuntime(companySourceMember, site);
