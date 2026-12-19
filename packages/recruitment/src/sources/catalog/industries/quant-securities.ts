import { quantSecuritiesDirections } from '../../../domain/job/industries/quant-securities.js';
import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as quantpi } from '../../companies/quantpi/catalog.js';
import { companySourceMember as pine } from '../../companies/pine/catalog.js';
import { companySourceMember as galaxyderivatives } from '../../companies/galaxyderivatives/catalog.js';
import { companySourceMember as qianxiang } from '../../companies/qianxiang/catalog.js';
import { companySourceMember as yanfu } from '../../companies/yanfu/catalog.js';
import { companySourceMember as csc108 } from '../../companies/csc108/catalog.js';
import { companySourceMember as dwzq } from '../../companies/dwzq/catalog.js';
import { companySourceMember as nesc } from '../../companies/nesc/catalog.js';
import { companySourceMember as foundersc } from '../../companies/foundersc/catalog.js';
import { companySourceMember as ebscn } from '../../companies/ebscn/catalog.js';
import { companySourceMember as guosen } from '../../companies/guosen/catalog.js';
import { companySourceMember as cicc } from '../../companies/cicc/catalog.js';

/** 量化机构、衍生品公司和证券公司按公开招聘主体独立接入。 */
export const quantSecuritiesIndustryPackage: IndustrySourcePackage = {
  ...quantSecuritiesDirections,
  industry: '量化与证券',
  version: '0.1.0',
  enabledByDefault: false,
  extension: {
    media: {
      'industry.quant-securities': 'chart.svg',
      'company.quantpi': 'quantpi.jpg',
      'company.pine': 'pine.jpg',
      'company.galaxyderivatives': 'galaxyderivatives.png',
      'company.qianxiang': 'qianxiang.jpg',
      'company.yanfu': 'yanfu.svg',
      'company.csc108': 'csc108.png',
      'company.dwzq': 'dwzq.png',
      'company.nesc': 'nesc.jpg',
      'company.foundersc': 'foundersc.png',
      'company.ebscn': 'ebscn.png',
      'company.guosen': 'guosen.png',
      'company.cicc': 'cicc.png',
    },
    description:
      '覆盖量化投资、衍生品与证券业务。启用后可同步各机构官网职位，按量化研究、量化开发和金融工程等方向筛选。',
  },
  companies: [
    quantpi,
    pine,
    galaxyderivatives,
    qianxiang,
    yanfu,
    csc108,
    dwzq,
    nesc,
    foundersc,
    ebscn,
    guosen,
    cicc,
  ],
};
