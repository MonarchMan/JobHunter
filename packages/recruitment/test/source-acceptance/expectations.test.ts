import { describe, expect, it } from 'vitest';
import { firstPartyPhysicalSourceCatalog } from '../../src/sources/catalog/industry-packages.js';
import type { FirstPartySourceSeed } from '../../src/sources/catalog/types.js';
import { acceptsCategory, checkPartitionIds } from './expectations.js';

/** 按正式目录逐条取来源，不从被验收的归一化结果派生预期。 */
function target(key: string): FirstPartySourceSeed {
  const entry = firstPartyPhysicalSourceCatalog.find(({ source }) => source.adapterKey === key);
  if (!entry) throw new Error('来源不存在 ' + key);
  return entry;
}

describe('各物理来源的验收口径（IND-021）', () => {
  it.each([
    ['ecoflow.campus', ['campus', 'internship']],
    ['sungrow.social', ['social', 'internship']],
    ['didi.intern', ['internship']],
    ['kuaishou.intern.campus', ['internship']],
    ['ecoflow.social', ['social']],
    ['wanxiang.social.project', ['social']],
    ...['growatt', 'shoto', 'wanxiang', 'welion', 'xupai', 'ztt'].map(
      (key) => [key + '.social', [null]] as const,
    ),
  ] as const)('仅接受 %s 实际声明的性质', (key, categories) => {
    const actual = ['campus', 'social', 'internship', null].filter((category) =>
      acceptsCategory(target(key), category),
    );
    expect(actual).toEqual(categories);
  });

  it('独立系统可以重号，只有同轮共享编号的分区重号才失败', () => {
    const owners = new Map<string, string>();
    const ids = new Set(['123']);
    for (const key of ['wanxiang.social', 'wanxiang.social.project', 'minimax.intern'])
      checkPartitionIds(owners, target(key), 1, ids);
    const other = target('minimax.intern.social');
    checkPartitionIds(owners, other, 2, ids);
    expect(() => {
      checkPartitionIds(owners, other, 1, ids);
    }).toThrow(/重复入库/);
  });
});
