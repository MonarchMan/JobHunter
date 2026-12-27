import { describe, expect, it } from 'vitest';
import { assertExamples } from '../../../../scripts/test/examples.js';
import { normalizeJobTaxonomy } from '../../src/domain/job/taxonomy.js';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { mokaEntry, parseMokaJob } from '../../src/sources/shared/moka/protocol.js';
import { selectCategoryIds } from '../../src/sync/family-scope.js';
import { mokaSemiconductorFixture as moka } from '../fixtures/semiconductor.js';
import { offlineSources, samplePage } from './offline-http.js';

const runtime = createFirstPartySourceComposition();
const offline = offlineSources(runtime);
const mixed = { ...moka, commitment: null, projectFolder: null };

describe('金融企业官方来源（IRC-001）', () => {
  it('微众银行实习和应届按独立项目核实，不使用 Moka 公共域名', () => {
    const site = 'https://campus.webank.com/campus-recruitment/webankhr/';
    expect(mokaEntry('webank.intern')).toBe(site + '16056#/jobs');
    expect(mokaEntry('webank.campus')).toBe(site + '20060#/jobs');
  });

  it('富途社招站排除暂停或关闭的实习，正式职位不混入实习渠道', async () => {
    const key = 'futu.intern.social';
    const records = ['pause', 'closed', 'open'].map((status, index) =>
      parseMokaJob(
        {
          ...mixed,
          id: '018f0000-0000-4000-8000-00000000901' + String(index),
          orgId: 'futu5',
          hireMode: 1,
          status,
          commitment: status === 'open' ? '全职' : '实习',
        },
        key,
      ),
    );
    const page = samplePage(() => records);
    const result = await offline.discover(key, { ...offline.context(key), page });
    expect(result.jobs).toEqual([]);
    expect(result.complete).toMatchObject({ coverage: 'complete', discoveredCount: 0 });
    const social = 'futu.social';
    const regular = await offline.discover(social, { ...offline.context(social), page });
    expect(regular.jobs.map((job) => job.externalJobId)).toEqual([records[2]?.id]);
  });

  it('九坤按详情职能或实习生职称分流，明确用工性质优先，赛事报名不冒充职位', () => {
    const official = { ...mixed, orgId: 'ubiquantrecruit', zhineng: { name: '实习招聘' } };
    const parse = (fields: Record<string, unknown>): string =>
      parseMokaJob({ ...official, ...fields }, 'ubiquant.campus', true).category;
    expect(parse({})).toBe('internship');
    expect(parse({ commitment: '全职' })).toBe('campus');
    const dev = { zhineng: { name: '开发类' } };
    expect(parse({ ...dev, title: '算法实习生（研发方向）' })).toBe('internship');
    expect(parse({ ...dev, title: '实习生导师' })).toBe('campus');
    const title = '【合成量化联赛】报名入口';
    expect(parse({ ...dev, title, jobDescription: '赛事报名' })).toBe('program');
    expect(parse({ ...dev, title })).toBe('campus');
    expect(parse({ ...dev, jobDescription: '开发赛事报名系统' })).toBe('campus');
  });

  it('天弘两个门户仅在没有项目和性质时接受实习生职称或明确的实习项目', () => {
    const role = { ...mixed, orgId: 'thfund', title: '信用研究实习生' };
    expect(parseMokaJob(role, 'thfund.intern').category).toBe('internship');
    const social = { ...role, hireMode: 1, title: '交易岗（日常实习可转暑期-上海）' };
    expect(parseMokaJob(social, 'thfund.intern.social').category).toBe('internship');
    expect(parseMokaJob({ ...social, commitment: '全职' }, 'thfund.social').category).toBe(
      'social',
    );
    const full = { ...role, projectFolder: { name: '应届招聘' } };
    expect(parseMokaJob(full, 'thfund.campus').category).toBe('campus');
    expect(parseMokaJob({ ...role, title: '实习生招聘专员' }, 'thfund.campus').category).toBe(
      'campus',
    );
  });
});

describe('金融企业官方来源（IRC-002）', () => {
  it('嘉实按实习专站归类全职实习，社招站另按职位性质分流', () => {
    const role = { ...mixed, orgId: 'jsfund', commitment: '全职', title: '日常实习-产品助理' };
    expect(mokaEntry('jsfund.intern')).toContain('/campus-recruitment/jsfund/44330#/jobs');
    expect(parseMokaJob(role, 'jsfund.intern').category).toBe('internship');
    const social = { ...role, hireMode: 1, title: '产品助理' };
    expect(mokaEntry('jsfund.intern.social')).toContain('/social-recruitment/jsfund/44123#/jobs');
    expect(parseMokaJob(social, 'jsfund.social').category).toBe('social');
    const intern = { ...social, commitment: '实习' };
    expect(parseMokaJob(intern, 'jsfund.intern.social').category).toBe('internship');
  });

  it('嘉实仅校招门户有可核对的列表职能编号，多类交叉时保留所有匹配项', () => {
    const { adapter } = runtime.registry.resolve('jsfund.campus', {});
    expect(selectCategoryIds(adapter, ['测试'])).toEqual(['77889']);
    expect(selectCategoryIds(adapter, ['销售'])).toEqual(['65719']);
    expect(selectCategoryIds(adapter, ['研发'])).toEqual(['77889', '65716']);
    expect(selectCategoryIds(adapter, ['研发', '销售'])).toBeUndefined();
    for (const key of ['jsfund.intern', 'jsfund.intern.social', 'jsfund.social']) {
      expect(runtime.registry.resolve(key, {}).adapter.categoryId).toBeUndefined();
    }
  });

  it.each([
    ['cmschina', '全部地区', '实习地点：北京、上海等项目所在城市', '北京、上海等项目所在城市'],
    ['cmschina', '全部地区', '工作地点：全国各地', '全国各地'],
    ['cmschina', '全部地区', '实习部门：全国各分支机构', '全部地区'],
    ['cmschina', '上海市', '工作地点：全国各地', '上海市'],
    ['htsec', '全部地区', '工作地点：全国各地', '全部地区'],
  ])('%s 地点为 %s 时按明确的地点行核实 %s', async (slug, workPlaceStr, line, location) => {
    const key = slug + '.intern';
    const row = {
      postId: '1ace',
      postName: '产品助理',
      orgCode: '0',
      company: '样本组织',
      recruitType: 12,
      workPlaceStr,
      workPlaceList: [{ name: workPlaceStr }],
    };
    const ctx = offline.context(key, (req) => ({
      state: '200',
      type: 'success',
      data: req.url.includes('listPositionDetail')
        ? { ...row, company: undefined, workContent: '产品部门\n' + line + '\n负责分析需求' }
        : { pageForm: { currentPage: 1, pageSize: 15, dataCount: 1, pageData: [row] } },
    }));
    expect(await offline.normalized(key, ctx)).toMatchObject([{ locations: [location] }]);
  });

  it.each([
    ['unionpay', 'join.unionpay.com', 'SU6551ec6e4c45f74c9a423549'],
    ['cmschina', 'wecruit.hotjob.cn', 'SU629dbc0c0dcad452299bc0f7'],
  ])('%s 使用独立套件和三种类别，业务错误不得当作空职位列表', async (slug, host, suite) => {
    for (const [channel, code] of Object.entries({ intern: '12', campus: '1', social: '2' })) {
      const key = slug + '.' + channel;
      const empty = offline.context(key, (request) => {
        const url = new URL(request.url);
        expect(url.hostname).toBe(host);
        expect(url.pathname).toBe('/wecruit/positionInfo/listPosition/' + suite);
        expect(new URLSearchParams(request.body).get('recruitType')).toBe(code);
        return {
          state: '200',
          type: 'success',
          data: { pageForm: { currentPage: 0, pageSize: 0, dataCount: 0, pageData: [] } },
        };
      });
      expect((await offline.discover(key, empty)).complete).toMatchObject({
        coverage: 'complete',
        discoveredCount: 0,
      });
      const denied = offline.context(key, () => ({ state: '403', type: 'error', data: null }));
      await expect(offline.discover(key, denied)).rejects.toMatchObject({
        category: 'parse_changed',
      });
    }
  });
});

describe('金融岗位方向（IRC-004）', () => {
  assertExamples([
    ['行情开发工程师', '研发', '行情系统开发'],
    ['Mobile Engineer (Market Data)', '研发', '行情系统开发'],
    ['财富管理运营经理', '运营', '财富管理运营'],
    ['金融产品经理', '产品', '金融产品'],
    ['反欺诈策略分析师', '数据', '风控策略'],
    ['研究型实习生-券商工作流金融智能体研究', '研发', '金融智能体研发'],
    ['金融智能体产品经理', '产品', '产品经理'],
    ['支付网关研发工程师', '研发', '支付系统开发'],
    ['支付清算运营岗', '运营', '清结算运营'],
    ['支付系统测试工程师', '测试', '测试'],
    ['信用卡产品经理', '产品', '信用卡产品'],
    ['公司金融客户经理', '销售', '对公客户经理'],
    ['大中企业客户经理（长沙）', '销售', '对公客户经理'],
    ['审贷官', '职能', '授信审查'],
    ['授信审批岗', '职能', '授信审查'],
    ['客户经理助理', '销售', '客户经理助理'],
    ['业务审计岗', '职能', '内部审计'],
    ['财富顾问岗（分支机构）', '销售', '财富管理顾问'],
    ['私人银行家/财富管理总监', '销售', '财富管理顾问'],
    ['金融科技岗（武汉）', '其他', null],
    ['信息技术业务助理', '其他', null],
    ['后台开发岗', '研发', '后端'],
    ['银行核心系统开发工程师', '研发', '银行系统开发'],
    ['银行核心系统运维工程师', '运营', '银行系统运维'],
    ['量化实现实习生', '研发', '量化开发'],
    ['低延迟交易系统开发工程师', '研发', '低延迟交易开发'],
    ['指数投资研究员', '数据', '指数研究'],
    ['信用研究员', '数据', '固定收益研究'],
    ['2027届校招-股票行业分析师', '数据', '股票研究'],
    ['博士后工作站研究员（资产配置方向）', '数据', '资产配置研究'],
    ['投行项目承做岗（债券及ABS业务方向）', '职能', '投行项目承做'],
    ['合规风控管理实习生', '职能', '合规管理'],
    ['投后管理岗（招商致远资本）', '职能', '投后管理'],
    ['机构客户经理岗（华南）', '销售', '机构客户经理'],
    ['交易后数据工程师', '数据', '金融数据工程'],
    ['银行核心系统测试工程师', '测试', '测试'],
    ['低延迟交易系统产品经理', '产品', '产品经理'],
    ['模型量化算法工程师', '研发', '算法'],
  ])('按职责区分 %s', (title, jobFamily, jobSubfamily) => {
    expect(normalizeJobTaxonomy(title)).toEqual({ jobFamily, jobSubfamily });
  });
});
