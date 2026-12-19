import { describe, expect, it } from 'vitest';
import { campusDetail, campusRecords } from '../../src/sources/companies/ecovacs/campus.js';

const link = 'https://www.liepin.com/lptjob/10001';

/** 专题保留三个品牌区，职位链接须限定到本企业的两个分区并按 ID 去重。 */
function project(url: string): string {
  const categories = [{ positions: [{ link: url }] }];
  const body = JSON.stringify({
    group: { name: '科沃斯集团总部', categories },
    ecovacs: { name: '科沃斯(ECOVACS)', categories },
    tif: { name: '添可(TINECO)', categories: [{ positions: [{ link: link + '2' }] }] },
  });
  return `const JOBS = ${body};`;
}

/** 详情的官网身份、招聘主体和职位正文独立于推荐列表。 */
const posting = {
  '@type': 'JobPosting',
  identifier: { propertyID: 'liepin.com', value: '10001' },
  title: '感知算法工程师',
  url: link,
  hiringOrganization: { name: '科沃斯', sameAs: 'https://www.liepin.com/company/9277742/' },
  description: '岗位职责包括构建室内机器人地图并完成移动平台的导航算法调试。',
  jobLocation: { address: { addressRegion: '苏州' } },
  educationRequirements: '硕士',
};
const detail = '<script type="application/ld+json">' + JSON.stringify(posting) + '</script>';

describe('科沃斯校园专题（AME-003）', () => {
  it('只读静态数据，拒绝外部站点、混入的脚本和损坏的清单', () => {
    expect(campusRecords(project(link))).toEqual([{ id: '10001', category: 'campus' }]);
    expect(() => campusRecords(project(link.replace('www.liepin.com', 'example.org')))).toThrow();
    expect(() => campusRecords(project(link) + 'alert(1)')).toThrow();
    expect(() => campusRecords('const JOBS = {};')).toThrow();
  });

  it('核实机构、岗位 ID 和唯一的在招正文', () => {
    expect(campusDetail(detail, '10001')).toMatchObject({
      externalJobId: '10001',
      title: posting.title,
      description: posting.description,
      locations: ['苏州'],
      recruitmentCategory: 'campus',
    });
    expect(() => campusDetail(detail, '10002')).toThrow();
    expect(() => campusDetail(detail.replace('9277742', '9277743'), '10001')).toThrow();
    expect(() => campusDetail(detail + detail, '10001')).toThrow();
  });

  it('已暂停的职位不采集推荐卡片，编号不符时不能推断下线', () => {
    const paused = '<link href="https://m.liepin.com/lptjob/10001">该职位已暂停招聘';
    expect(() => campusDetail(paused + detail, '10001')).toThrow(
      expect.objectContaining({ category: 'not_found', closedJobId: '10001' }),
    );
    expect(() => campusDetail(paused, '10002')).toThrow(
      expect.objectContaining({ category: 'parse_changed', closedJobId: null }),
    );
  });
});
