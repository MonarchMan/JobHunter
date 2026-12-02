import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as smic } from '../../companies/smic/catalog.js';
import { companySourceMember as ymtc } from '../../companies/ymtc/catalog.js';

/** 半导体首批公司纯清单，发布版本由用户明确同意后初始化。 */
export const semiconductorIndustryPackage: IndustrySourcePackage = {
  key: 'semiconductor',
  industry: '半导体',
  version: '0.1.0',
  extension: {
    media: {
      'industry.semiconductor': 'chip.svg',
      'company.smic': 'smic.png',
      'company.ymtc': 'ymtc.png',
    },
    description:
      '半导体行业涉及集成电路制造、存储芯片和相关工艺研发。本来源包首批收录中芯国际与长江存储的官方招聘渠道。\n\n可在来源页查看实习、校招和社招渠道，同步后在职位页查看官网职责、任职要求与工作地点。',
  },
  companies: [smic, ymtc],
};
