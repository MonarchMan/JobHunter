import { describe, expect, it } from 'vitest';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { composeSourceRuntime } from '../../src/sources/catalog/runtime.js';
import { overlappingIndustries } from '../fixtures/industry-packages.js';
import { parseSelection, selectSources } from './selection.js';
import { firstPartyPhysicalSourceCatalog } from '../../src/sources/catalog/industry-packages.js';
import type { FirstPartySourceSeed } from '../../src/sources/catalog/types.js';
import { acceptsCategory, checkPartitionIds } from './expectations.js';

const composition = createFirstPartySourceComposition();

describe('真实同步验收范围（IND-018）', () => {
  it('允许前导分隔符、等号和多值，默认执行两轮完整同步', () => {
    expect(parseSelection(['--', '--company=atl, eve,atl'])).toEqual({
      company: ['atl', 'eve'],
      industry: [],
      source: [],
      protocol: [],
      rounds: 2,
    });
    expect(parseSelection(['--source', 'atl.intern', '--rounds', '3']).rounds).toBe(3);
  });

  it('拒绝无范围、错误选项、空值、位置参数和重复覆盖', () => {
    for (const args of [
      [],
      ['--rounds', '1'],
      ['--compny', 'atl'],
      ['--company'],
      ['--company', '--source', 'atl.intern'],
      ['--company', 'atl', 'eve'],
      ['--industry', 'gaming', '--'],
      ['--industry='],
      ['--source', 'atl.intern,'],
      ['--protocol', 'dayee, ,feishu'],
      ['--company', 'atl', '--company', 'eve'],
      ['--company', 'atl', '--rounds=1', '--rounds=2'],
    ])
      expect(() => parseSelection(args), args.join(' ')).toThrow();
    for (const rounds of ['0', '-1', '1.5', '1e2', '2pages', '9007199254740992'])
      expect(() => parseSelection(['--source=atl.intern', `--rounds=${rounds}`])).toThrow(/rounds/);
  });

  it('多维筛选只取交集，保留声明协议与物理入口的原始身份', () => {
    const targets = selectSources(
      composition,
      parseSelection([
        '--industry=new-energy',
        '--company=atl,ecoflow',
        '--protocol=dayee,feishu',
        '--source=atl.intern,ecoflow.social',
      ]),
    );
    expect(targets.map((target) => target.source.adapterKey).sort()).toEqual([
      'atl.intern',
      'ecoflow.social',
    ]);
    const atl = targets.find((target) => target.company.slug === 'atl');
    expect(atl).toMatchObject({
      industry: 'new-energy',
      protocol: 'dayee',
      channel: { type: 'intern' },
      source: { adapterKey: 'atl.intern' },
    });
    expect(atl?.source.baseUrl).toContain('atlbattery.com');
  });

  it('直接调用验收也不得意外越过范围与轮数检查', () => {
    const selection = parseSelection(['--source=atl.intern']);
    expect(() => selectSources(composition, { ...selection, source: [] })).toThrow(/须指定/);
    expect(() => selectSources(composition, { ...selection, rounds: 0 })).toThrow(/rounds/);
  });

  it('任一维度中部分值拼错、没有交集或只有人工入口均拒绝执行', () => {
    for (const args of [
      ['--industry=gaming,gamin'],
      ['--company=atl,atll'],
      ['--protocol=dayee,daye'],
      ['--source=atl.intern,atl.intrn'],
      ['--industry=gaming', '--company=mihoyo,atl'],
      ['--company=atl', '--protocol=feishu'],
      ['--company=lianlian'],
    ])
      expect(() => selectSources(composition, parseSelection(args)), args.join(' ')).toThrow(
        /未匹配/,
      );
  });

  it('仅允许按完整来源键选择实验入口，任何情况下均禁止已阻塞入口', () => {
    const broad = selectSources(composition, parseSelection(['--industry=internet-technology']));
    expect(broad.every(({ source }) => source.supportStatus === 'supported')).toBe(true);
    const explicit = selectSources(composition, parseSelection(['--source=didi.campus.elite']));
    expect(explicit).toMatchObject([
      {
        protocol: 'custom',
        source: { adapterKey: 'didi.campus.elite', supportStatus: 'experimental' },
      },
    ]);
    expect(() =>
      selectSources(composition, parseSelection(['--source=didi.campus,pinduoduo.social'])),
    ).toThrow(/阻塞.*pinduoduo.social/);
  });

  it('共享企业只验收一次，同渠道的多个入口仍分开，归属使用实际选中的行业', () => {
    const owners = selectSources(
      composition,
      parseSelection(['--industry=smart-manufacturing,embodied-intelligence', '--company=unitree']),
    );
    expect(owners.map(({ source }) => source.adapterKey).sort()).toEqual([
      'unitree.campus.beisen',
      'unitree.intern.beisen',
      'unitree.social',
      'unitree.social.beisen',
    ]);
    expect(owners.every((target) => target.protocol === 'custom')).toBe(true);
    const selected = selectSources(
      composition,
      parseSelection(['--industry=embodied-intelligence', '--source=unitree.social']),
    );
    expect(selected).toMatchObject([{ industry: 'embodied-intelligence' }]);
  });

  it('不得把另一行业同渠道的专属分区误归给当前行业', () => {
    const shared = composeSourceRuntime(overlappingIndustries());
    expect(() =>
      selectSources(
        shared,
        parseSelection(['--industry=internet-technology', '--source=didi.campus.elite']),
      ),
    ).toThrow(/未匹配/);
    expect(selectSources(shared, parseSelection(['--source=didi.campus.elite']))).toMatchObject([
      { industry: 'smart-auto' },
    ]);
  });
});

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
