import { smartAutoDirections } from '../../../domain/job/industries/smart-auto.js';
import type { IndustrySourcePackage } from '../industry-package.js';
import { companySourceMember as byd } from '../../companies/byd/catalog.js';
import { companySourceMember as nio } from '../../companies/nio/catalog.js';
import { companySourceMember as xpeng } from '../../companies/xpeng/catalog.js';
import { companySourceMember as lixiang } from '../../companies/lixiang/catalog.js';
import { companySourceMember as momenta } from '../../companies/momenta/catalog.js';
import { companySourceMember as horizon } from '../../companies/horizon/catalog.js';
import { companySourceMember as ponyai } from '../../companies/ponyai/catalog.js';
import { companySourceMember as weride } from '../../companies/weride/catalog.js';
import { companySourceMember as zyt } from '../../companies/zyt/catalog.js';
import { companySourceMember as desaysv } from '../../companies/desaysv/catalog.js';
import { companySourceMember as hesai } from '../../companies/hesai/catalog.js';
import { companySourceMember as leapmotor } from '../../companies/leapmotor/catalog.js';
import { companySourceMember as geely } from '../../companies/geely/catalog.js';
import { companySourceMember as zeekr } from '../../companies/zeekr/catalog.js';
import { companySourceMember as blacksesame } from '../../companies/blacksesame/catalog.js';
import { companySourceMember as robosense } from '../../companies/robosense/catalog.js';
import { companySourceMember as zeron } from '../../companies/zeron/catalog.js';
import { companySourceMember as hirain } from '../../companies/hirain/catalog.js';

/** 智能汽车行业插件；互联网中的小米、华为暂不加入。 */
export const smartAutoIndustryPackage: IndustrySourcePackage = {
  ...smartAutoDirections,
  industry: '智能汽车',
  version: '0.2.1',
  extension: {
    media: {
      'industry.smart-auto': 'car.svg',
      'company.byd': 'byd.ico',
      'company.nio': 'nio.ico',
      'company.xpeng': 'xpeng.ico',
      'company.lixiang': 'lixiang.ico',
      'company.momenta': 'momenta.png',
      'company.horizon': 'horizon.ico',
      'company.ponyai': 'ponyai.png',
      'company.weride': 'weride.ico',
      'company.zyt': 'zyt.jpg',
      'company.desaysv': 'desaysv.svg',
      'company.hesai': 'hesai.png',
      'company.leapmotor': 'leapmotor.ico',
      'company.geely': 'geely.ico',
      'company.zeekr': 'zeekr.png',
      'company.blacksesame': 'blacksesame.png',
      'company.robosense': 'robosense.svg',
      'company.zeron': 'zeron.jpg',
      'company.hirain': 'hirain.ico',
    },
    description:
      '智能汽车行业连接整车研发与智能驾驶技术。整车企业负责把动力、底盘、座舱等系统集成为量产车型，智能驾驶技术企业则为车辆提供感知、决策软件或车载计算芯片。\n\n' +
      '这个来源包汇集了比亚迪、蔚来、小鹏、理想等整车企业的招聘官网，也收录了 Momenta 和地平线等智能驾驶技术公司的招聘入口。想进入汽车行业时，可以同时了解车企和技术供应商正在招聘哪些岗位。\n\n' +
      '例如，关注辅助驾驶方向时，可以分别同步目标车企和技术公司的招聘渠道，再对照官网职位说明，看工作更侧重算法开发、软件集成还是整车验证。来源页按公司区分实习、校招和社招，方便从适合自己的渠道开始。',
  },
  companies: [
    byd,
    nio,
    xpeng,
    lixiang,
    momenta,
    horizon,
    ponyai,
    weride,
    zyt,
    desaysv,
    hesai,
    leapmotor,
    geely,
    zeekr,
    blacksesame,
    robosense,
    zeron,
    hirain,
  ],
};
