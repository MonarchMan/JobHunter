import { createMokaCompanyRuntime } from '../../shared/moka/runtime.js';
import { companySourceMember } from './catalog.js';

/** 集团校招按公司投递，详情再次核对完整的招聘法人。 */
export const companySourceRuntime = createMokaCompanyRuntime(
  companySourceMember,
  '浙江正泰新能源开发有限公司',
);
