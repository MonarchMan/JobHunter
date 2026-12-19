import { describe, expect, it } from 'vitest';
import { companySourceMember as agibot } from '../../src/sources/companies/agibot/catalog.js';
import { companySourceMember as ubtech } from '../../src/sources/companies/ubtech/catalog.js';
import { companySourceMember as spiritai } from '../../src/sources/companies/spiritai/catalog.js';
import { companySourceMember as x2robot } from '../../src/sources/companies/x2robot/catalog.js';
import {
  parseDeepRoboticsDetail,
  parseDeepRoboticsList,
} from '../../src/sources/companies/deeprobotics/runtime.js';

const campusUrl = 'https://www.deeprobotics.cn/recruit/campus.html';
const detailUrl = 'https://www.deeprobotics.cn/recruit/detail/129.html';
const list = `<div class="recruit-list__body">
  <a href="${detailUrl}" class="recruit-list__row">机器人测试</a>
</div><!-- 分页位置 -->`;
const detail = `<link rel="canonical" href="${detailUrl}">
  <nav class="breadcrumb"><a href="${campusUrl}">校园招聘</a></nav>
  <h1 class="recruit-detail__title">机器人测试</h1>
  <div class="recruit-detail__meta"><span>测试</span><span>杭州/北京</span><span>本科</span></div>
  <div class="recruit-detail__txt"><p>设计仿真试验。</p></div>
  <div class="recruit-detail__txt"><p>了解机器人控制。</p></div>`;

describe('具身智能官网招聘', () => {
  it('独立招聘分区分别注册，共用校园门户按官方招聘性质或项目分流', () => {
    expect(agibot.catalog.map((row) => row.sources[0]?.baseUrl)).toEqual([
      'https://agirobot.jobs.feishu.cn/internrecruitment/position/list',
      'https://agirobot.jobs.feishu.cn/campusrecruitment/position/list',
      'https://agirobot.jobs.feishu.cn/socialrecruitment/position/list',
    ]);
    expect(ubtech.protocol.portals.map(({ route, categories }) => [route, categories])).toEqual([
      ['intern', ['3']],
      ['campus', ['2']],
      ['social', ['1']],
    ]);
    const campus = 'https://nwd4iy9rd2s.jobs.feishu.cn/campusofSpiritAI/position/list';
    expect(spiritai.catalog.slice(0, 2).map((row) => row.sources[0]?.baseUrl)).toEqual([
      campus,
      campus,
    ]);
    const project = 'https://x2-robot.jobs.feishu.cn/912130/position/list';
    expect(x2robot.catalog.slice(0, 2).map((row) => row.sources[0]?.baseUrl)).toEqual([
      project,
      project,
    ]);
  });

  it('云深处只认官网详情链接，分页结构改变和不明空页不得完成同步', () => {
    expect(parseDeepRoboticsList(list, 'campus')).toEqual({
      records: [{ id: '129', category: 'campus' }],
      total: null,
      pageSize: 1,
      hasNext: false,
    });
    expect(() => parseDeepRoboticsList(list + '<button>下一页</button>', 'campus')).toThrow();
    expect(() => parseDeepRoboticsList(list.replace('www.', 'test.'), 'campus')).toThrow();
    expect(() =>
      parseDeepRoboticsList('<div class="recruit-list__body"></div><!-- 分页位置 -->', 'campus'),
    ).toThrow();
  });

  it('云深处核对规范链接及栏目，正文包含职责和要求，不采集工作地址以外的页面信息', () => {
    expect(parseDeepRoboticsDetail(detail, '129', 'campus', campusUrl)).toMatchObject({
      title: '机器人测试',
      locations: ['杭州', '北京'],
      educationText: '本科',
      description: '设计仿真试验。\n\n了解机器人控制。',
      detailUrl,
    });
    expect(() => parseDeepRoboticsDetail(detail, '777', 'campus', campusUrl)).toThrow();
    expect(() =>
      parseDeepRoboticsDetail(detail, '129', 'social', campusUrl.replace('campus', 'society')),
    ).toThrow();
  });
});
