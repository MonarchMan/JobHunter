import { describe, expect, it } from 'vitest';
import { assertExamples } from '../../../../scripts/test/examples.js';
import { normalizeJobTaxonomy } from '../../src/domain/job/taxonomy.js';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { mokaEntry, parseMokaJob } from '../../src/sources/shared/moka/protocol.js';
import { mokaSemiconductorFixture as moka } from '../fixtures/semiconductor.js';
import { offlineSources, samplePage } from './offline-http.js';

const offline = offlineSources(createFirstPartySourceComposition());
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

describe('金融岗位方向（IRC-004）', () => {
  assertExamples([
    ['行情开发工程师', '研发', '行情系统开发'],
    ['Mobile Engineer (Market Data)', '研发', '行情系统开发'],
    ['财富管理运营经理', '运营', '财富管理运营'],
    ['金融产品经理', '产品', '金融产品'],
    ['后台开发岗', '研发', '后端'],
    ['银行核心系统开发工程师', '研发', '银行系统开发'],
    ['银行核心系统运维工程师', '运营', '银行系统运维'],
    ['量化实现实习生', '研发', '量化开发'],
    ['低延迟交易系统开发工程师', '研发', '低延迟交易开发'],
    ['指数投资研究员', '数据', '指数研究'],
    ['信用研究员', '数据', '固定收益研究'],
    ['交易后数据工程师', '数据', '金融数据工程'],
    ['银行核心系统测试工程师', '测试', '测试'],
    ['低延迟交易系统产品经理', '产品', '产品经理'],
    ['模型量化算法工程师', '研发', '算法'],
  ])('按职责区分 %s', (title, jobFamily, jobSubfamily) => {
    expect(normalizeJobTaxonomy(title)).toEqual({ jobFamily, jobSubfamily });
  });
});
