import type { IndustrySourceRuntime } from '../runtime.js';
import { newEnergyIndustryPackage } from './new-energy.js';
import { companySourceRuntime as catl } from '../../companies/catl/runtime.js';
import { companySourceRuntime as atl } from '../../companies/atl/runtime.js';
import { companySourceRuntime as ampace } from '../../companies/ampace/runtime.js';
import { companySourceRuntime as sunwoda } from '../../companies/sunwoda/runtime.js';
import { companySourceRuntime as cosmx } from '../../companies/cosmx/runtime.js';
import { companySourceRuntime as eve } from '../../companies/eve/runtime.js';
import { companySourceRuntime as gotion } from '../../companies/gotion/runtime.js';
import { companySourceRuntime as envisionEnergy } from '../../companies/envision-energy/runtime.js';
import { companySourceRuntime as hithium } from '../../companies/hithium/runtime.js';
import { companySourceRuntime as liwinon } from '../../companies/liwinon/runtime.js';
import { companySourceRuntime as calb } from '../../companies/calb/runtime.js';
import { companySourceRuntime as svolt } from '../../companies/svolt/runtime.js';
import { companySourceRuntime as farasis } from '../../companies/farasis/runtime.js';
import { companySourceRuntime as lishen } from '../../companies/lishen/runtime.js';
import { companySourceRuntime as changhongEnergy } from '../../companies/changhong-energy/runtime.js';
import { companySourceRuntime as fegroup } from '../../companies/fegroup/runtime.js';
import { companySourceRuntime as welion } from '../../companies/welion/runtime.js';
import { companySourceRuntime as xingheng } from '../../companies/xingheng/runtime.js';
import { companySourceRuntime as chilwee } from '../../companies/chilwee/runtime.js';
import { companySourceRuntime as xupai } from '../../companies/xupai/runtime.js';
import { companySourceRuntime as wanxiang } from '../../companies/wanxiang/runtime.js';
import { companySourceRuntime as highpowertech } from '../../companies/highpowertech/runtime.js';
import { companySourceRuntime as qingtao } from '../../companies/qingtao/runtime.js';
import { companySourceRuntime as shoto } from '../../companies/shoto/runtime.js';
import { companySourceRuntime as visionGroup } from '../../companies/vision-group/runtime.js';
import { companySourceRuntime as highstar } from '../../companies/highstar/runtime.js';
import { companySourceRuntime as greelto } from '../../companies/greelto/runtime.js';
import { companySourceRuntime as sungrow } from '../../companies/sungrow/runtime.js';
import { companySourceRuntime as hyperstrong } from '../../companies/hyperstrong/runtime.js';
import { companySourceRuntime as chintEnergy } from '../../companies/chint-energy/runtime.js';
import { companySourceRuntime as goodwe } from '../../companies/goodwe/runtime.js';
import { companySourceRuntime as growatt } from '../../companies/growatt/runtime.js';
import { companySourceRuntime as ecoflow } from '../../companies/ecoflow/runtime.js';
import { companySourceRuntime as ztt } from '../../companies/ztt/runtime.js';
import { companySourceRuntime as huayou } from '../../companies/huayou/runtime.js';
import { companySourceRuntime as ronbay } from '../../companies/ronbay/runtime.js';
import { companySourceRuntime as easpring } from '../../companies/easpring/runtime.js';
import { companySourceRuntime as cxtc } from '../../companies/cxtc/runtime.js';
import { companySourceRuntime as cngr } from '../../companies/cngr/runtime.js';
import { companySourceRuntime as desayHunan } from '../../companies/desay-hunan/runtime.js';
import { companySourceRuntime as btrchina } from '../../companies/btrchina/runtime.js';

/** 按纯清单的公司顺序注册新能源招聘来源。 */
export const newEnergyRuntime: IndustrySourceRuntime = {
  manifest: newEnergyIndustryPackage,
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
