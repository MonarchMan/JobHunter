import { newEnergyDirections } from '../../../domain/job/industries/new-energy.js';
import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as catl } from '../../companies/catl/catalog.js';
import { companySourceMember as atl } from '../../companies/atl/catalog.js';
import { companySourceMember as ampace } from '../../companies/ampace/catalog.js';
import { companySourceMember as sunwoda } from '../../companies/sunwoda/catalog.js';
import { companySourceMember as cosmx } from '../../companies/cosmx/catalog.js';
import { companySourceMember as eve } from '../../companies/eve/catalog.js';
import { companySourceMember as gotion } from '../../companies/gotion/catalog.js';
import { companySourceMember as envisionEnergy } from '../../companies/envision-energy/catalog.js';
import { companySourceMember as hithium } from '../../companies/hithium/catalog.js';
import { companySourceMember as liwinon } from '../../companies/liwinon/catalog.js';
import { companySourceMember as calb } from '../../companies/calb/catalog.js';
import { companySourceMember as svolt } from '../../companies/svolt/catalog.js';
import { companySourceMember as farasis } from '../../companies/farasis/catalog.js';
import { companySourceMember as lishen } from '../../companies/lishen/catalog.js';
import { companySourceMember as changhongEnergy } from '../../companies/changhong-energy/catalog.js';
import { companySourceMember as fegroup } from '../../companies/fegroup/catalog.js';
import { companySourceMember as welion } from '../../companies/welion/catalog.js';
import { companySourceMember as xingheng } from '../../companies/xingheng/catalog.js';
import { companySourceMember as chilwee } from '../../companies/chilwee/catalog.js';
import { companySourceMember as xupai } from '../../companies/xupai/catalog.js';
import { companySourceMember as wanxiang } from '../../companies/wanxiang/catalog.js';
import { companySourceMember as highpowertech } from '../../companies/highpowertech/catalog.js';
import { companySourceMember as qingtao } from '../../companies/qingtao/catalog.js';
import { companySourceMember as shoto } from '../../companies/shoto/catalog.js';
import { companySourceMember as visionGroup } from '../../companies/vision-group/catalog.js';
import { companySourceMember as highstar } from '../../companies/highstar/catalog.js';
import { companySourceMember as greelto } from '../../companies/greelto/catalog.js';
import { companySourceMember as sungrow } from '../../companies/sungrow/catalog.js';
import { companySourceMember as hyperstrong } from '../../companies/hyperstrong/catalog.js';
import { companySourceMember as chintEnergy } from '../../companies/chint-energy/catalog.js';
import { companySourceMember as goodwe } from '../../companies/goodwe/catalog.js';
import { companySourceMember as growatt } from '../../companies/growatt/catalog.js';
import { companySourceMember as ecoflow } from '../../companies/ecoflow/catalog.js';
import { companySourceMember as ztt } from '../../companies/ztt/catalog.js';
import { companySourceMember as huayou } from '../../companies/huayou/catalog.js';
import { companySourceMember as ronbay } from '../../companies/ronbay/catalog.js';
import { companySourceMember as easpring } from '../../companies/easpring/catalog.js';
import { companySourceMember as cxtc } from '../../companies/cxtc/catalog.js';
import { companySourceMember as cngr } from '../../companies/cngr/catalog.js';
import { companySourceMember as desayHunan } from '../../companies/desay-hunan/catalog.js';
import { companySourceMember as btrchina } from '../../companies/btrchina/catalog.js';

/** 新能源行业官方招聘入口，按工作簿企业顺序组织。 */
export const newEnergyIndustryPackage: IndustrySourcePackage = {
  ...newEnergyDirections,
  enabledByDefault: false,
  industry: '新能源',
  version: '0.1.0',
  extension: {
    description: '动力电池、储能和新能源材料企业的官方招聘渠道。',
  },
  companies: [
    catl,
    atl,
    ampace,
    sunwoda,
    cosmx,
    eve,
    gotion,
    envisionEnergy,
    hithium,
    liwinon,
    calb,
    svolt,
    farasis,
    lishen,
    changhongEnergy,
    fegroup,
    welion,
    xingheng,
    chilwee,
    xupai,
    wanxiang,
    highpowertech,
    qingtao,
    shoto,
    visionGroup,
    highstar,
    greelto,
    sungrow,
    hyperstrong,
    chintEnergy,
    goodwe,
    growatt,
    ecoflow,
    ztt,
    huayou,
    ronbay,
    easpring,
    cxtc,
    cngr,
    desayHunan,
    btrchina,
  ],
};
