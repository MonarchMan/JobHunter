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
import { companySourceMember as mthreads } from '../../companies/mthreads/catalog.js';
import { companySourceMember as metax } from '../../companies/metax/catalog.js';
import { companySourceMember as cxmt } from '../../companies/cxmt/catalog.js';
import { companySourceMember as naura } from '../../companies/naura/catalog.js';
import { companySourceMember as primarius } from '../../companies/primarius/catalog.js';
import { companySourceMember as gigadevice } from '../../companies/gigadevice/catalog.js';
import { companySourceMember as espressif } from '../../companies/espressif/catalog.js';
import { companySourceMember as skyverse } from '../../companies/skyverse/catalog.js';
import { companySourceMember as nvidia } from '../../companies/nvidia/catalog.js';

/** 半导体企业及其本地品牌标识，招聘协议由各公司目录提供。 */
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
      'company.mthreads': 'mthreads.png',
      'company.metax': 'metax.svg',
      'company.cxmt': 'cxmt.svg',
      'company.naura': 'naura.png',
      'company.primarius': 'primarius.svg',
      'company.gigadevice': 'gigadevice.svg',
      'company.espressif': 'espressif.png',
      'company.skyverse': 'skyverse.png',
      'company.nvidia': 'nvidia.png',
    },
    description:
      '半导体是一类导电能力介于导体和绝缘体之间的材料，硅是其中常见的一种。利用这类材料制成的晶体管，可以像微小的开关一样控制电流。把大量晶体管按特定方式连接起来，就能组成执行运算、存储数据的电路。手机里的处理器和存储芯片都用到了这项技术。\n\n' +
      '一颗芯片从图纸走向量产，需要多家企业协作。设计团队确定电路的功能和布局，晶圆厂借助光刻、刻蚀等工艺，把一层层电路做在晶圆上。切割后的芯片还要经过封装，才能得到保护并与外部电路连接。测试则贯穿晶圆加工和成品出厂等多个环节。\n\n' +
      '半导体插件收录了芯片设计、制造、设备和封装测试企业的招聘官网。你可以根据做过的电路、实验或项目，选择感兴趣的环节查找岗位。\n\n' +
      '## 从项目经历选公司\n\n' +
      '- 做过数字电路或处理器项目，可以从紫光展锐、寒武纪开始。搜「数字IC」或「芯片验证」，看团队需要你设计功能模块，还是搭建验证环境、编写测试用例。\n' +
      '- 有光刻、刻蚀或薄膜实验经验，可以对照中芯国际和中微公司的岗位。晶圆厂关注工艺稳定性和良率，设备研发团队还要解决机台设计和调试问题。\n' +
      '- 熟悉仪器测量或失效分析，可以查看长电科技的封装测试岗位，关注测试程序开发、参数测量和可靠性试验。\n\n' +
      '## 分清「验证」和「测试」\n\n' +
      '在「来源」同步目标公司的招聘渠道后，进入「职位」多选这几家公司，分别搜索「验证」和「测试」。如果你想继续做仿真，留意职责里的覆盖率分析、波形调试等内容。如果更喜欢在实验室操作实物，看看岗位是否涉及样片测量和自动测试设备。',
  },
  companies: [
    smic,
    ymtc,
    huahong,
    amec,
    jcet,
    unisoc,
    omnivision,
    montage,
    hygon,
    cambricon,
    mthreads,
    metax,
    cxmt,
    naura,
    primarius,
    gigadevice,
    espressif,
    skyverse,
    nvidia,
  ],
};
