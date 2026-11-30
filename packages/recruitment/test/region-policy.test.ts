import { describe, expect, it } from 'vitest';
import { classifyJobRegion } from '../src/sync/region-policy.js';

describe('domestic job locations (AUTO-008)', () => {
  it.each([
    '嘉兴',
    '佛山',
    '茂名',
    '阳江',
    '湛江',
    '肇庆',
    '晋城',
    '湖州',
    '柳州',
    '石河子',
    '济源',
    '潜江',
    '儋州',
    '阿坝藏族羌族自治州',
    '延边朝鲜族自治州',
    '黔西南布依族苗族自治州',
    '呼伦贝尔',
    '阿里地区',
    '张掖',
    '海东',
    '中卫',
    '上海',
    '全国',
    '远程',
  ])('recognizes %s without a province prefix', (location) => {
    expect(classifyJobRegion([location])).toBe('domestic');
  });
  it('recognizes official city suffixes, province prefixes and multiple domestic locations', () => {
    expect(classifyJobRegion(['嘉兴市', '广东省佛山市南海区', '湖州 / 柳州'])).toBe('domestic');
  });
  it.for([[], [''], ['合成城市'], ['待定'], ['未知市'], ['Somewhere']])(
    'does not accept unknown locations %j',
    (locations) => {
      expect(classifyJobRegion(locations)).toBe('unknown');
    },
  );
  it.for([['新加坡'], ['海外'], ['美国'], ['佛山', '东京'], ['中国 / 纽约']])(
    'preserves foreign-first exclusion %j',
    (locations) => {
      expect(classifyJobRegion(locations)).toBe('non_domestic');
    },
  );
});
