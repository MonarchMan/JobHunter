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
      '智能汽车通过摄像头、雷达等传感器感知周围环境，再由车载计算机分析路况，控制车辆的部分驾驶动作。以自适应巡航为例，前车减速时，系统可以根据两车的相对速度和距离调整车速，等前方道路畅通后再逐步恢复到设定速度。\n\n' +
      '汽车的智能化和电动化是两个不同的技术方向。前者关心车辆如何感知、判断和行动，后者关心车辆怎样获得和使用动力。燃油车也能配备驾驶辅助系统。除了驾驶功能，座舱里的语音交互、导航和车内设备联动也是车企和供应商共同开发的产品。\n\n' +
      '智能汽车插件汇集整车厂、智能驾驶团队和零部件供应商的招聘官网。你可以围绕一项车载功能，看看小鹏、理想等车企和 Momenta、禾赛科技等技术公司分别需要哪些专业能力。\n\n' +
      '## 以自动泊车为例\n\n' +
      '- 感知与定位负责识别车位线、障碍物和车辆位置。做过图像或点云处理，可以从「感知算法」「定位建图」找起。\n' +
      '- 决策规划与底盘控制要算出可行的泊车路线，并让车辆按预期转向、加减速。相关职位常用「路径规划」「规划控制」等名称。\n' +
      '- 仿真与整车测试要复现窄车位、突然出现行人等场景，检查车辆的反应。想做这类工作，可以关注「智驾仿真」「整车测试」。\n\n' +
      '## 对比同名岗位的工作内容\n\n' +
      '在「来源」各选一家车企和一家供应商，同步对应的实习、校招或社招渠道。到「职位」同时选中两家公司，输入「感知」查看岗位详情。同样是感知算法工程师，有的团队侧重训练模型，有的更关心模型在车载芯片上的运行速度和内存占用。准备项目介绍时，可以据此选择要展示的实验结果。',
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
