import { semiconductorDirections } from '../../../domain/job/industries/semiconductor.js';
import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as smic } from '../../companies/smic/catalog.js';
import { companySourceMember as ymtc } from '../../companies/ymtc/catalog.js';
import { companySourceMember as huahong } from '../../companies/huahong/catalog.js';
import { companySourceMember as amec } from '../../companies/amec/catalog.js';
import { companySourceMember as jcet } from '../../companies/jcet/catalog.js';
import { companySourceMember as unisoc } from '../../companies/unisoc/catalog.js';
import { companySourceMember as omnivision } from '../../companies/omnivision/catalog.js';
import { companySourceMember as montage } from '../../companies/montage/catalog.js';
import { companySourceMember as hygon } from '../../companies/hygon/catalog.js';
import { companySourceMember as cambricon } from '../../companies/cambricon/catalog.js';

/** 半导体十家公司纯清单，包版本保持用户已批准的初始版本。 */
export const semiconductorIndustryPackage: IndustrySourcePackage = {
  ...semiconductorDirections,
  industry: '半导体',
  version: '0.1.0',
  extension: {
    media: {
      'industry.semiconductor': 'chip.svg',
      'company.smic': 'smic.png',
      'company.ymtc': 'ymtc.png',
      'company.huahong': 'huahong.png',
      'company.amec': 'amec.png',
      'company.jcet': 'jcet.png',
      'company.unisoc': 'unisoc.png',
      'company.omnivision': 'omnivision.png',
      'company.montage': 'montage.svg',
      'company.hygon': 'hygon.ico',
      'company.cambricon': 'cambricon.png',
    },
    description:
      '收录中芯国际、长江存储、华虹、中微、长电、紫光展锐、豪威、澜起、海光和寒武纪的官方招聘渠道，覆盖芯片设计、制造、设备、封装和存储。',
  },
  companies: [smic, ymtc, huahong, amec, jcet, unisoc, omnivision, montage, hygon, cambricon],
};
