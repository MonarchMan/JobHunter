import { createFeishuCompanyRuntime } from '../../shared/feishu/runtime.js';
import { companySourceMember } from './catalog.js';

/** 度小满校园官网缺少 recruit_type，仅在已核实独立校招分区时回退。 */
export const companySourceRuntime = createFeishuCompanyRuntime(companySourceMember, {
  campus: 'campus',
});
