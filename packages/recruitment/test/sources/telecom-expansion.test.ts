import { describe, expect, it } from 'vitest';
import { normalizeJobTaxonomy } from '../../src/domain/job/taxonomy.js';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { parseMokaJob } from '../../src/sources/shared/moka/protocol.js';
import { mokaSemiconductorFixture as moka } from '../fixtures/semiconductor.js';
import { manufacturingFixtures } from '../fixtures/smart-manufacturing.js';
import { offlineSources, samplePage } from './offline-http.js';

const { context, normalized } = offlineSources(createFirstPartySourceComposition());

describe('通信企业的招聘项目及职位身份（IRC-001、IRC-003）', () => {
  it.each([
    ['zte.intern', 'internship', '100076448', '实习生招聘', '100022014', '应届生招聘'],
    ['zte.campus', 'campus', '100022014', '应届生招聘', '100076448', '实习生招聘'],
  ] as const)('%s 按项目分流并保留官方详情', async (key, type, id, name, otherId, otherName) => {
    const jobs = await normalized(key, {
      ...context(key),
      page: samplePage((request) => {
        expect(request.url).toBe('https://app.mokahr.com/campus-recruitment/zte/46903#/jobs');
        const row = { ...moka, orgId: 'zte', commitment: null };
        return [
          parseMokaJob({ ...row, projectFolder: { id: Number(id), name } }, key),
          parseMokaJob(
            {
              ...row,
              id: manufacturingFixtures.id,
              projectFolder: { id: otherId, name: otherName },
            },
            key,
          ),
        ];
      }),
    });
    expect(jobs).toMatchObject([
      {
        recruitmentCategory: type,
        detailUrl: 'https://app.mokahr.com/campus-recruitment/zte/46903#/job/' + moka.id,
      },
    ]);
  });

  it.each([
    { id: 90000, name: '未知招聘项目' },
    { id: 100076448, name: '应届生招聘' },
  ])('中兴新增项目或项目名称改变时不应当作空列表', (projectFolder) => {
    expect(() => parseMokaJob({ ...moka, orgId: 'zte', projectFolder }, 'zte.campus')).toThrow(
      'Moka recruitment project differs.',
    );
  });

  it.each([
    ['zte.social', 'zte', 'social-recruitment/zte/47588', 'social'],
    ['ruijie.campus', 'ruijie', 'campus-recruitment/ruijie/136206', 'campus'],
    ['ruijie.campus.star', 'ruijie', 'campus-recruitment/ruijie/188133', 'campus'],
    ['ruijie.social', 'ruijie', 'apply/ruijie/26518', 'social'],
    ['fiberhome.campus', 'whfhtx', 'campus-recruitment/whfhtx/73922', 'campus'],
    ['fiberhome.social', 'whfhtx', 'social-recruitment/whfhtx/73921', 'social'],
  ] as const)('%s 只接收指定租户并排除星辰计划中的交流项目', async (key, orgId, site, category) => {
    const entry = 'https://app.mokahr.com/' + site;
    const jobs = await normalized(key, {
      ...context(key),
      page: samplePage((request) => {
        expect(request.responseShape).toBe('moka-public-jobs');
        expect(request.url).toBe(entry + '#/jobs');
        const row = {
          ...moka,
          orgId,
          hireMode: category === 'campus' ? 2 : 1,
          commitment: '全职',
          projectFolder: null,
        };
        const job = parseMokaJob(row, key);
        if (key !== 'ruijie.campus.star') return [job];
        const cooperation = parseMokaJob(
          {
            ...row,
            id: manufacturingFixtures.id,
            title: '星辰-非应届在校生',
            commitment: '其它',
            jobDescription: '课题共创。本职位不进入校园招聘流程。',
          },
          key,
        );
        return [job, cooperation];
      }),
    });
    expect(jobs).toMatchObject([
      { recruitmentCategory: category, detailUrl: entry + '#/job/' + moka.id },
    ]);
    expect(() => parseMokaJob({ ...moka, orgId: 'other' }, key)).toThrow(
      'Moka job company differs.',
    );
  });

  it.each([
    ['innolight.campus', '300308', '201', '2', 'campus'],
    ['innolight.social', 'index', '101', '1', 'social'],
  ] as const)('%s 使用各自门户的真实职位链接', async (key, site, id, parentId, category) => {
    const root = 'https://zj-innolight.jobs.feishu.cn/' + site + '/position';
    const jobs = await normalized(key, {
      ...context(key),
      page: samplePage((request) => {
        expect(request.url).toBe(root + '/list');
        return [id, '202'].map((type) => ({
          ...manufacturingFixtures.insta360,
          id: '990' + type,
          detailUrl: root + '/990' + type + '/detail',
          recruit_type: {
            id: type,
            name: type === '202' ? '实习' : '正式',
            parent: { id: parentId, name: category },
          },
        }));
      }),
    });
    expect(jobs).toMatchObject([
      { recruitmentCategory: category, detailUrl: root + '/990' + id + '/detail' },
    ]);
  });
});

describe('光通信和智算网络岗位方向（IRC-004）', () => {
  it.each([
    ['射频开发工程师', '研发', '射频设计'],
    ['光学工程师(硅光芯片设计方向)', '研发', '硅光设计'],
    ['高速光模块硬件工程师', '研发', '光模块研发'],
    ['光模块/器件工程师（博士）', '研发', '光模块研发'],
    ['光纤光缆研发工程师', '研发', '光纤光缆研发'],
    ['27星辰-智算和智算网络实验室', '研发', '智算网络研发'],
    ['27星辰-光电互连实验室', '研发', '光电互连研发'],
    ['光互联测试工程师', '测试', '光互连测试'],
    ['光模块研发质量工程师', '质量', null],
    ['光模块采购专员', '供应链', '采购'],
    ['光模块转产支持工程师', '其他', null],
    ['光电互连实验室-产品经理', '产品', '产品经理'],
    ['智算网络售前解决方案经理', '销售', null],
  ])('%s 以职责区分相近产品方向', (title, jobFamily, jobSubfamily) => {
    expect(normalizeJobTaxonomy(title)).toEqual({ jobFamily, jobSubfamily });
  });
});
