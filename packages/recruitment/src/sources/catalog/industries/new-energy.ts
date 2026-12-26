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
    media: {
      'company.catl': 'catl.svg',
      'company.atl': 'atl.png',
      'company.ampace': 'ampace.svg',
      'company.sunwoda': 'sunwoda.png',
      'company.cosmx': 'cosmx.png',
      'company.eve': 'eve.ico',
      'company.gotion': 'gotion.png',
      'company.envision-energy': 'envision-energy.svg',
      'company.hithium': 'hithium.png',
      'company.liwinon': 'liwinon.png',
      'company.calb': 'calb.png',
      'company.svolt': 'svolt.png',
      'company.farasis': 'farasis.svg',
      'company.lishen': 'lishen.ico',
      'company.changhong-energy': 'changhong-energy.ico',
      'company.fegroup': 'fegroup.png',
      'company.welion': 'welion.png',
      'company.xingheng': 'xingheng.png',
      'company.chilwee': 'chilwee.ico',
      'company.xupai': 'xupai.ico',
      'company.wanxiang': 'wanxiang.png',
      'company.highpowertech': 'highpowertech.png',
      'company.qingtao': 'qingtao.ico',
      'company.shoto': 'shoto.ico',
      'company.vision-group': 'vision-group.png',
      'company.highstar': 'highstar.svg',
      'company.greelto': 'greelto.jpg',
      'company.sungrow': 'sungrow.svg',
      'company.hyperstrong': 'hyperstrong.png',
      'company.chint-energy': 'chint-energy.png',
      'company.goodwe': 'goodwe.ico',
      'company.growatt': 'growatt.png',
      'company.ecoflow': 'ecoflow.svg',
      'company.ztt': 'ztt.png',
      'company.huayou': 'huayou.svg',
      'company.ronbay': 'ronbay.png',
      'company.easpring': 'easpring.png',
      'company.cxtc': 'cxtc.png',
      'company.cngr': 'cngr.png',
      'company.desay-hunan': 'desay-hunan.jpg',
      'company.btrchina': 'btrchina.png',
    },
    description:
      '新能源行业围绕太阳能、风能等能源的开发和利用展开，涉及发电、储能和用电等多个环节。晴天的中午，光伏电站往往能发出较多的电。到了傍晚，日照减弱，用电需求却可能上升。储能电站可以在电力充裕时充电，在用电高峰时放电，缓解供需错位。\n\n' +
      '电池也是连接电力和交通行业的重要产品。同样采用锂离子电池，汽车要在有限的车身空间里兼顾续航、重量和充电速度，储能电站则要考虑大批电池长期反复充放电后的可用容量、维护成本和运行安全。不同用途会影响材料选择、电芯设计和测试方法。\n\n' +
      '新能源插件重点收录电池材料、电芯制造、储能系统和光伏逆变器企业的招聘官网。你可以从熟悉的研究方向出发，比较同一类技术在实验室、电池工厂和储能项目中的不同用途。\n\n' +
      '## 从材料到储能系统\n\n' +
      '- 在贝特瑞等材料企业，可以关注「正极」「负极」和「材料研发」。岗位常涉及材料制备、结构表征，以及不同配方对电池性能的影响。\n' +
      '- 在宁德时代、亿纬锂能等电池企业，「电芯研发」关注容量、寿命和安全性能，「电芯工艺」则要让产线加工出的电芯保持一致。\n' +
      '- 关注储能系统，可以查看阳光电源、海博思创等企业。学过电力电子，可以搜「变流器」。有控制软件经验，可以搜「能量管理」。\n\n' +
      '## 按工作地点筛选校招岗位\n\n' +
      '先在「来源」同步目标公司的校招渠道，再到「职位」选中公司和意向城市。以「电池测试」为例，打开详情后留意测试对象是单颗电芯、电池包还是整套储能系统，再核对实际工作地点。研发中心、生产基地和项目现场可能分布在不同城市。\n\n' +
      '部分渠道只提供招聘公告或网申入口，可以直接从公司卡片打开原文，查看申请条件和截止时间。',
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
