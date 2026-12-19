import { describe, expect, it } from 'vitest';
import { companySourceMember as duxiaoman } from '../../src/sources/companies/duxiaoman/catalog.js';
import { companySourceMember as lianlian } from '../../src/sources/companies/lianlian/catalog.js';
import { parseThsPage } from '../../src/sources/companies/ths/runtime.js';

/** 合成同花顺公开招聘响应，独立指定系列与页容量，不使用生产字典生成预期。 */
function fixture(id: number, series: string, size = 10): Record<string, unknown> {
  return {
    success: true,
    erro_code: '0',
    ex_data: {
      success: true,
      current: 2,
      size,
      total: 1,
      apply_show_do_list: [
        { id: 123, apply_recruitment_series_id: id, apply_recruitment_series_name: series },
      ],
    },
  };
}

describe('金融科技招聘分区', () => {
  it('连连未公开工作地点，社招只展示有时限的官网链接', () => {
    expect(lianlian.catalog.flatMap(({ sources }) => sources)).toEqual([]);
    const social = lianlian.catalog.find(({ channel }) => channel.type === 'social');
    expect(social?.channel.enabledByDefault).toBe(false);
    expect(social?.channel.links?.['public-list']?.expiresAt).toBe('2027-07-01T00:00:00+08:00');
  });
  it('度小满只对独立校招门户启用采集，混合门户保留手工入口', () => {
    const sources = duxiaoman.catalog.flatMap(({ sources }) => sources);
    expect(sources.map(({ adapterKey }) => adapterKey)).toEqual(['duxiaoman.campus']);
    const manual = duxiaoman.catalog.filter(({ channel }) => channel.type !== 'campus');
    expect(manual).toHaveLength(2);
    for (const entry of manual) expect(entry.channel.links).toBeDefined();
  });
  it('同花顺页面实际未满才结束翻页，官网总数仅用于核对', () => {
    expect(parseThsPage(fixture(54, '日常实习', 1), 'intern')).toMatchObject({
      terminal: false,
      page: 2,
      items: [{ id: 123 }],
    });
    expect(parseThsPage(fixture(55, '云软件校招'), 'campus').terminal).toBe(true);
    expect(parseThsPage(fixture(56, '社招'), 'social').terminal).toBe(true);
  });
  it('同花顺拒绝招聘系列漂移、渠道混用与业务错误', () => {
    expect(() => parseThsPage(fixture(54, '校招'), 'intern')).toThrow();
    expect(() => parseThsPage(fixture(54, '日常实习'), 'campus')).toThrow();
    expect(() => parseThsPage({ ...fixture(56, '社招'), success: false }, 'social')).toThrow();
  });
});
