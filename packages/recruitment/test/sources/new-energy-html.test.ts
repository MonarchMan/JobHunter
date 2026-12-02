import { describe, expect, it } from 'vitest';
import { parseGrowattPage } from '../../src/sources/companies/growatt/runtime.js';
import { parseXupaiPage } from '../../src/sources/companies/xupai/runtime.js';

import { growatt, xupai } from '../fixtures/new-energy-public-portals.js';

describe('新能源企业自建招聘列表', () => {
  it('古瑞瓦特按官网下一页导航读取短页，跳号时报告解析错误', () => {
    expect(parseGrowattPage(growatt, 1)).toMatchObject({
      records: [{ title: '测试工程师', place: '深圳', description: '负责样机测试。' }],
      hasNext: true,
    });
    expect(() => parseGrowattPage(growatt.replace('page=2', 'page=4'), 1)).toThrow(/不连续/);
  });

  it('旭派只认职位列表内的真实卡片，空页、错页、验证页分别处理', () => {
    expect(parseXupaiPage(xupai, 1)).toEqual({ records: [], hasNext: false, total: null });
    const card =
      '<li><h3>测试工程师</h3><button data-jobid="42"></button><div class="met-editor">负责测试</div></li>';
    expect(parseXupaiPage(xupai.replace('</ul>', card + '</ul>'), 1).records).toMatchObject([
      { id: '42', title: '测试工程师', description: '负责测试' },
    ]);
    expect(() => parseXupaiPage(xupai, 2)).toThrow(/页码/);
    expect(() => parseXupaiPage('<html>访问验证</html>', 1)).toThrow();
  });
});
