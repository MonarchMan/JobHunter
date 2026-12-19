import { bankingDirections } from '../../../domain/job/industries/banking.js';
import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as bankofbeijing } from '../../companies/bankofbeijing/catalog.js';
import { companySourceMember as mintai } from '../../companies/mintai/catalog.js';
import { companySourceMember as ghbank } from '../../companies/ghbank/catalog.js';
import { companySourceMember as smbccn } from '../../companies/smbccn/catalog.js';
import { companySourceMember as czcb } from '../../companies/czcb/catalog.js';
import { companySourceMember as hxb } from '../../companies/hxb/catalog.js';
import { companySourceMember as citiccard } from '../../companies/citiccard/catalog.js';
import { companySourceMember as gzcb } from '../../companies/gzcb/catalog.js';
import { companySourceMember as tzbank } from '../../companies/tzbank/catalog.js';
import { companySourceMember as fjhxbank } from '../../companies/fjhxbank/catalog.js';
import { companySourceMember as bolz } from '../../companies/bolz/catalog.js';
import { companySourceMember as zzbank } from '../../companies/zzbank/catalog.js';
import { companySourceMember as szrcb } from '../../companies/szrcb/catalog.js';

/** 银行及独立招聘的专营机构，门户中保留实际发布单位。 */
export const bankingIndustryPackage: IndustrySourcePackage = {
  ...bankingDirections,
  industry: '银行',
  version: '0.1.0',
  enabledByDefault: false,
  extension: {
    media: {
      'industry.banking': 'bank.svg',
      'company.bankofbeijing': 'bankofbeijing.png',
      'company.mintai': 'mintai.png',
      'company.ghbank': 'ghbank.png',
      'company.smbccn': 'smbccn.jpg',
      'company.czcb': 'czcb.png',
      'company.hxb': 'hxb.png',
      'company.citiccard': 'citiccard.png',
      'company.gzcb': 'gzcb.png',
      'company.tzbank': 'tzbank.png',
      'company.fjhxbank': 'fjhxbank.png',
      'company.bolz': 'bolz.png',
      'company.zzbank': 'zzbank.png',
      'company.szrcb': 'szrcb.png',
    },
    description: '覆盖股份制银行、城商行、农商行、外资银行及信用卡中心的官方招聘渠道。',
  },
  companies: [
    bankofbeijing,
    mintai,
    ghbank,
    smbccn,
    czcb,
    hxb,
    citiccard,
    gzcb,
    tzbank,
    fjhxbank,
    bolz,
    zzbank,
    szrcb,
  ],
};
