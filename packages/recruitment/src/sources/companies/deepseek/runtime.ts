import { createMokaCardCompanyRuntime, type MokaEmployment } from '../../shared/moka/cards.js';
import { companySourceMember } from './catalog.js';

/** 只认正文中的招聘方向或岗位类别。无专栏时保留官网社招分区，不根据标题推断实习。 */
export const deepseekEmployment: MokaEmployment = ({ description }) => {
  const nature =
    /(?:【岗位类别】\s*[：:]?\s*|招聘方向\s*【)((?:实习|全职)(?:\s*\/\s*(?:实习|全职))?)/u.exec(
      description ?? '',
    )?.[1];
  if (!nature?.includes('实习')) return '正式';
  return nature.includes('全职') ? '兼收' : '实习';
};

/** 实习与全职兼收的官方岗位在两种招聘类型下都可找到。 */
export const companySourceRuntime = createMokaCardCompanyRuntime(
  companySourceMember,
  deepseekEmployment,
);
