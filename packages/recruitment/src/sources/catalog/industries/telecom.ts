import { telecomDirections } from '../../../domain/job/industries/telecom.js';
import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as h3c } from '../../companies/h3c/catalog.js';
import { companySourceMember as aspire } from '../../companies/aspire/catalog.js';
import { companySourceMember as sunwave } from '../../companies/sunwave/catalog.js';
import { companySourceMember as tfcsz } from '../../companies/tfcsz/catalog.js';
import { companySourceMember as xztechai } from '../../companies/xztechai/catalog.js';
import { companySourceMember as eoptolink } from '../../companies/eoptolink/catalog.js';
import { companySourceMember as haige } from '../../companies/haige/catalog.js';
import { companySourceMember as yealink } from '../../companies/yealink/catalog.js';
import { companySourceMember as cudt } from '../../companies/cudt/catalog.js';
import { companySourceMember as milesight } from '../../companies/milesight/catalog.js';

/** 通信行业按企业独立招聘主体组织，运营商子公司仅代表本企业。 */
export const telecomIndustryPackage: IndustrySourcePackage = {
  ...telecomDirections,
  industry: '通信',
  version: '0.1.0',
  enabledByDefault: false,
  extension: {
    media: {
      'industry.telecom': 'tower.svg',
      'company.h3c': 'h3c.png',
      'company.aspire': 'aspire.png',
      'company.sunwave': 'sunwave.png',
      'company.tfcsz': 'tfcsz.png',
      'company.xztechai': 'xztechai.png',
      'company.eoptolink': 'eoptolink.png',
      'company.haige': 'haige.png',
      'company.yealink': 'yealink.png',
      'company.cudt': 'cudt.png',
      'company.milesight': 'milesight.png',
    },
    description: '覆盖网络设备、光通信、无线通信、物联网与运营商数字服务企业的官方招聘渠道。',
  },
  companies: [h3c, aspire, sunwave, tfcsz, xztechai, eoptolink, haige, yealink, cudt, milesight],
};
