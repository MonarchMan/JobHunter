import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { assertExamples } from '../../../../scripts/test/examples.js';
import { describe, expect, it } from 'vitest';
import {
  composeJobDirections,
  firstPartyIndustryDirections,
} from '../../src/domain/job/directions.js';
import {
  canonicalJobFamilies,
  canonicalizeJobTaxonomy,
  jobDirections,
  normalizeJobTaxonomy,
} from '../../src/domain/job/taxonomy.js';
import {
  composeIndustryDirectory,
  firstPartyIndustryPackages,
} from '../../src/sources/catalog/industry-packages.js';

describe('job taxonomy', () => {
  assertExamples([
    ['财务系统方向-后端研发实习生', '研发', '后端'],
    ['供应链后端开发实习生（物流方向）', '研发', '后端'],
    ['营销平台-Java工程师', '研发', null],
    ['大模型应用实习生（搜索）-内容质量与数据服务平台', '研发', '算法'],
    ['高质量训练数据挖掘与构建研究', '研发', null],
    ['机器学习生产管理研发工程师', '研发', '算法'],
    ['芯片DFT设计工程师', '研发', '芯片设计'],
    ['芯片架构设计（向量计算方向）', '研发', '芯片设计'],
    ['电芯工艺开发工程师', '工艺', '电芯工艺'],
    ['工艺整合研发工程师-芯片研发', '工艺', null],
    ['研发质量高级工程师', '质量', null],
    ['供应链开发工程师', '供应链', null],
    ['自动驾驶测试交付工程师', '测试', '测试'],
    ['多模态数据开发工程师', '数据', null],
    ['大模型大客户销售', '销售', null],
    ['大模型售前解决方案专家', '销售', null],
    ['大模型技术招聘负责人', '职能', null],
    ['具身算法交付项目经理', '职能', null],
    ['具身算法项目经理', '职能', null],
    ['具身算法工程师', '研发', '具身算法'],
    ['品牌媒介运营经理（AI Infra）', '运营', null],
    ['AI基础设施运营', '运营', null],
    ['游戏美术馆运营总监', '运营', null],
    ['游戏美术设计师', '设计', '游戏美术'],
    ['AI基础设施研发工程师', '研发', 'AI 基础设施'],
    ['后端开发平台产品经理', '产品', '产品经理'],
    ['HR实习生-产品研发', '职能', null],
    ['软件开发测试工程师', '测试', '测试'],
    ['智能硬件测试软件开发（AI 增强）', '测试', '测试'],
    ['AI 应用工程师（人力资源方向）', '职能', null],
    ['机器人交互系统开发（声学/光学）', '研发', null],
    ['AI全栈开发（社交互动方向）实习生', '研发', null],
    ['智能技术工程师-数据工程&系统开发', '研发', null],
    ['影像效果产品经理', '产品', '产品经理'],
    ['影像算法实习生', '研发', '算法'],
    ['影像硬件测试工程师', '测试', '测试'],
    ['高级软件测试工程师（图库&影像）', '测试', '软件测试'],
    ['机器人关节电机驱动算法工程师', '研发', '算法'],
    ['Camera驱动工程师（实习）', '其他', null],
    ['采购工程师（结构件）', '供应链', '采购'],
    ['结构工艺工程师', '工艺', null],
    ['组织结构设计', '设计', null],
    ['运动规划产品经理', '产品', '产品经理'],
    ['辅助驾驶产品经理（泊车）', '产品', '产品经理'],
    ['感知算法数据工程师', '数据', null],
    ['智能驾驶功能安全测试工程师', '测试', '安全测试'],
    ['工艺工程师（激光雷达方向）', '工艺', null],
    ['底盘采购高级经理', '供应链', '采购'],
    ['3D打印质量工程师', '质量', null],
    ['工业软件销售经理', '销售', null],
    ['测试工程师（相机模组与视觉算法）', '测试', '测试'],
    ['域控制器采购经理', '供应链', '采购'],
    ['车载网络测试工程师', '测试', '测试'],
    ['底盘热管理质量工程师', '质量', null],
    ['液压系统销售经理', '销售', null],
    ['机器人调试设备采购', '供应链', '采购'],
    ['光学元件质量工程师', '质量', null],
  ])('distinguishes job duties from business context in %s', (title, jobFamily, jobSubfamily) => {
    expect(normalizeJobTaxonomy(title)).toEqual({ jobFamily, jobSubfamily });
  });

  assertExamples([
    ['后端开发', '研发', '后端'],
    ['算法工程师', '研发', '算法'],
    ['前端开发', '研发', '前端'],
    ['用户运营', '运营', null],
    ['未分类岗位', '其他', null],
    ['工程师', '其他', null],
    ['技术', '其他', null],
    ['Mobile Build Engineer', '其他', null],
    ['Customer Service Agent', '其他', null],
    ['校园招聘实习生', '其他', null],
    ['生产质量工程师', '质量', null],
    ['SQE工程师', '质量', null],
    ['办公生产力', '其他', null],
    ['供应链产技团队-AI算法工程师', '研发', '算法'],
    ['广告大模型算法工程师-智能销售', '研发', '算法'],
    ['供应链数据分析师', '数据', '数据分析'],
    ['设备维护工程师', '设备', '设备维护'],
    ['电池工艺工程师', '工艺', '电芯工艺'],
    ['材料研究员', '研发', '材料研发'],
    ['电芯研发工程师', '研发', '电芯研发'],
    ['生产计划专员', '生产', '生产计划'],
    ['芯片设计工程师', '研发', '芯片设计'],
    ['数字 IC 设计工程师', '研发', '数字IC'],
    ['半导体设备销售工程师', '销售', null],
    ['智能座舱测试工程师', '测试', '测试'],
    ['自动驾驶算法工程师', '研发', '自动驾驶'],
    ['大模型产品经理', '产品', '产品经理'],
    ['全模态大模型预训练算法实习生', '研发', '模型预训练'],
    ['预训练（数据/算法）研究员', '研发', '模型预训练'],
    ['【27届校招】后训练（数据/算法）研究员', '研发', '模型后训练'],
    ['预训练数据算法工程师（基座模型）', '研发', '模型预训练'],
    ['大模型算法工程师-预训练-日常实习', '研发', '模型预训练'],
    ['预训练数据工程师', '数据', null],
    ['后训练数据基建工程师', '数据', null],
    ['端侧大模型推理工程师', '研发', '模型推理'],
    ['AI Infra 产品经理（大模型训练/推理）', '产品', '产品经理'],
    ['具身智能算法工程师', '研发', '具身算法'],
    ['遥操作系统工程师', '研发', '遥操作'],
    ['产品质量工程师（具身智能机器人）', '质量', null],
    ['射频设计师(J11088)', '研发', '射频设计'],
    ['硅光芯片测试工程师', '测试', '硅光测试'],
    ['数通产品-硬件测试工程师', '测试', '测试'],
    ['风险模型（广州）', '数据', '风险建模'],
    ['校招-AI风控策略运营（水滴保质检）', '运营', '策略运营'],
    ['支付产品经理', '产品', '支付产品'],
    ['监管报送产品经理', '产品', '金融产品'],
    ['台州分行-综合柜员（三门）', '运营', '柜面服务'],
    ['小微客户经理', '销售', '零售客户经理'],
    ['风险管理系统后端开发工程师', '研发', '后端'],
    ['关卡策划实习生', '产品', '游戏策划'],
    ['游戏运营后台-后端开发工程师', '研发', '后端'],
    ['金融工程实习生', '数据', '金融工程'],
    ['量化系统开发工程师', '研发', '量化开发'],
    ['项目实习生-量化研究', '数据', '量化研究'],
    ['模型量化算法工程师', '研发', '算法'],
    ['软件测试工程师', '测试', '软件测试'],
    ['电芯采购工程师', '供应链', '采购'],
    ['机械设计工程师', '研发', '机械设计'],
    ['影像硬件高级工程师', '研发', '影像硬件'],
    ['图像传感器工程师（技术预研/硬件方向）', '研发', '影像硬件'],
    ['相机器件开发工程师（光学器件）', '研发', '影像硬件'],
    ['高级影像效果工程师', '研发', '影像效果开发'],
    ['影像测评工程师（IQE方向）', '测试', '影像测试'],
    ['高级Camera测试工程师', '测试', '影像测试'],
    ['Linux驱动开发工程师', '研发', '驱动开发'],
    ['资深存储驱动工程师', '研发', '驱动开发'],
    ['热设计实习生', '研发', '热设计'],
    ['结构工程师（吸尘器）', '研发', '机械设计'],
    ['结构高级工程师', '研发', '机械设计'],
    ['结构设计工程师-手机', '研发', '机械设计'],
    ['机器人运动规划与控制工程师', '研发', '机器人控制'],
    ['点云感知算法工程师（实习）', '研发', '感知算法'],
    ['毫米波雷达算法工程师-智能驾驶', '研发', '雷达算法'],
    ['规控算法工程师-智能驾驶', '研发', '决策规划'],
    ['计算机视觉算法工程师（定位建图方向）', '研发', '定位建图'],
    ['SLAM算法实习生', '研发', '定位建图'],
    ['智驾仿真开发工程师', '研发', '智驾仿真'],
    ['底盘电控系统工程师', '研发', '底盘控制'],
    ['预期功能安全工程师', '研发', '功能安全'],
    ['智能驾驶HIL仿真测试工程师', '测试', '硬件在环测试'],
    ['智驾台架测试工程师（HIL）', '测试', '硬件在环测试'],
    ['电机控制算法工程师', '研发', '电机控制'],
    ['具身智能视觉算法工程师', '研发', '视觉算法'],
    ['高级工业软件架构师', '研发', '工业软件开发'],
    ['3D打印工艺工程师', '工艺', '增材制造工艺'],
    ['自动驾驶规划控制算法实习生', '研发', '决策规划'],
    ['智驾域控制器资深软件工程师', '研发', '域控制器开发'],
    ['动力集成开发主管工程师', '研发', '动力集成开发'],
    ['新能源动力域控制系统OBD标定', '研发', '车辆标定'],
    ['空调热管理功能开发-极氪院', '研发', '热管理开发'],
    ['车载网络实习生', '研发', '车载网络开发'],
    ['工业机械臂运控算法工程师', '研发', '机器人控制'],
    ['嵌入式软件开发工程师（PLC）', '研发', '工业控制软件'],
    ['光学工程师（工业检测/测量方向）', '研发', '光学设计'],
    ['液压工程师-能源装备', '研发', '液压设计'],
    ['机器人调试工程师(售后)', '设备', '机器人调试'],
    ['光刻工艺工程师', '工艺', '光刻'],
  ])('%s maps to the canonical family and subfamily', (input, family, subfamily) => {
    expect(normalizeJobTaxonomy(input)).toEqual({ jobFamily: family, jobSubfamily: subfamily });
  });

  it('首方行业清单和二级方向按键一一对应，复用同一份声明', () => {
    expect(firstPartyIndustryPackages.map((pack) => pack.key)).toEqual(
      firstPartyIndustryDirections.map((item) => item.key),
    );
    for (const pack of firstPartyIndustryPackages) {
      expect(pack.jobDirections?.length ?? 0, pack.key).toBeGreaterThan(0);
      const declaration = firstPartyIndustryDirections.find(({ key }) => key === pack.key);
      expect(pack.jobDirections, pack.key).toBe(declaration?.jobDirections);
    }
  });

  it('交换行业顺序后保留既有方向与别名次序，子集只带入实际声明', () => {
    const reversed = firstPartyIndustryPackages.toReversed();
    expect(composeJobDirections(reversed)).toEqual(jobDirections);
    expect(composeIndustryDirectory(reversed).jobDirections).toEqual(jobDirections);
    const common = composeJobDirections([]);
    expect(composeIndustryDirectory([]).jobDirections).toEqual(common);
    expect(common.map(({ name }) => name)).not.toContain('模型推理');
    const subset = reversed.filter(({ key }) => ['gaming', 'smart-auto'].includes(key));
    const directions = composeJobDirections(subset);
    expect(directions.slice(0, common.length)).toEqual(common);
    expect(directions[common.length]?.name).toBe('自动驾驶');
    expect(directions.map(({ name }) => name)).toContain('游戏美术');
    expect(directions.map(({ name }) => name)).not.toContain('模型推理');
  });

  it('非内置行业按键合并方向，保留先声明的别名位置', () => {
    const first = {
      key: 'a-example',
      jobDirections: [
        { family: '工艺', name: '合成工艺', aliases: ['工艺甲', '共同别名'] },
        { family: '设计', name: '合成设计' },
      ],
    } as const;
    const second = {
      key: 'z-example',
      jobDirections: [
        { family: '运营', name: '合成运营' },
        { family: '工艺', name: '合成工艺', aliases: ['共同别名', '工艺乙'] },
      ],
    } as const;
    const directions = composeJobDirections([second, ...firstPartyIndustryPackages, first]);
    expect(directions).toEqual([
      ...jobDirections,
      { family: '工艺', name: '合成工艺', aliases: ['工艺甲', '共同别名', '工艺乙'] },
      { family: '设计', name: '合成设计', aliases: [] },
      { family: '运营', name: '合成运营', aliases: [] },
    ]);
    expect(composeJobDirections([first, second])).toEqual(composeJobDirections([second, first]));
    expect(() => composeJobDirections([first, first])).toThrow(/a-example/);
  });

  it('岗位分类可单独打包到浏览器，不加载企业清单和执行端', () => {
    const { metafile } = buildSync({
      entryPoints: [fileURLToPath(new URL('../../src/domain/job/taxonomy.ts', import.meta.url))],
      bundle: true,
      write: false,
      metafile: true,
      platform: 'browser',
      format: 'esm',
    });
    expect(Object.keys(metafile.inputs).filter((file) => !file.includes('/domain/job/'))).toEqual(
      [],
    );
  });

  it('uses the same direction catalog for profiles and every installed industry', () => {
    expect(composeIndustryDirectory(firstPartyIndustryPackages).jobDirections).toEqual(
      jobDirections,
    );
    for (const family of canonicalJobFamilies) {
      expect(normalizeJobTaxonomy(family).jobFamily).toBe(family);
    }
    for (const { family, name, aliases } of jobDirections) {
      for (const term of [name, ...(aliases ?? [])]) {
        expect(normalizeJobTaxonomy(term), term).toEqual({ jobFamily: family, jobSubfamily: name });
      }
    }
  });

  it('merges shared names once and rejects ambiguous directions or aliases', () => {
    expect(jobDirections.filter((item) => item.name === '可靠性测试')).toHaveLength(1);
    const [pack] = firstPartyIndustryPackages;
    if (!pack) throw new Error('Missing industry package');
    for (const name of ['算法', '后端', 'bi', '研发', 'a/b', '']) {
      expect(() =>
        composeIndustryDirectory([{ ...pack, jobDirections: [{ family: '工艺', name }] }]),
      ).toThrow();
    }
  });

  it('prefers job responsibilities to department hints and respects the parent family', () => {
    expect(
      canonicalizeJobTaxonomy({
        title: '风控建模岗',
        jobFamily: null,
        jobSubfamily: null,
        department: '风险管理部',
      }),
    ).toEqual({ jobFamily: '数据', jobSubfamily: '风险建模' });
    const job = {
      title: '设备维修工程师',
      jobFamily: '研发',
      jobSubfamily: '后端',
      department: '电芯研发中心',
    };
    expect(canonicalizeJobTaxonomy(job)).toEqual({ jobFamily: '设备', jobSubfamily: '设备维护' });
    expect(
      canonicalizeJobTaxonomy({ ...job, title: '工程师', jobFamily: null, jobSubfamily: null }),
    ).toEqual({ jobFamily: '研发', jobSubfamily: '电芯研发' });
  });
});
