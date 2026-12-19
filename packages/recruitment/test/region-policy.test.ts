import { assertExamples } from '../../../scripts/test/examples.js';
import { describe, expect, it } from 'vitest';
import { classifyJobRegion } from '../src/sync/region-policy.js';

describe('domestic job locations (AUTO-008)', () => {
  assertExamples([
    '嘉兴',
    '佛山',
    '湖州',
    '太仓',
    '太仓市',
    '石河子',
    '儋州',
    '阿坝藏族羌族自治州',
    '呼伦贝尔',
    '阿里地区',
    '张掖',
    '上海',
    '全国',
    '远程',
  ])('recognizes %s without a province prefix', (location) => {
    expect(classifyJobRegion([location])).toBe('domestic');
  });
  it('recognizes official city suffixes, province prefixes and multiple domestic locations', () => {
    expect(classifyJobRegion(['嘉兴市', '广东省佛山市南海区', '湖州 / 柳州'])).toBe('domestic');
  });
  assertExamples(
    [[], [''], ['合成城市'], ['待定'], ['Somewhere']].map((locations) => [locations] as const),
  )('does not accept unknown locations %j', (locations) => {
    expect(classifyJobRegion(locations)).toBe('unknown');
  });
  assertExamples(
    [['新加坡'], ['海外'], ['美国'], ['佛山', '东京'], ['太仓', '海外'], ['中国 / 纽约']].map(
      (locations) => [locations] as const,
    ),
  )('preserves foreign-first exclusion %j', (locations) => {
    expect(classifyJobRegion(locations)).toBe('non_domestic');
  });
});
