import { describe, expect, it } from 'vitest';
import {
  canonicalJobFamilies,
  jobDirections,
  normalizeJobTaxonomy,
} from '@jobhunter/recruitment/domain';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { officialCategories } from '../../src/sources/catalog/official-categories.js';
import { selectCategoryIds, sourceTaxonomy } from '../../src/sync/family-scope.js';

const { registry, catalog } = createFirstPartySourceComposition();
const neutral = { title: '工程师', department: null, jobFamily: null, jobSubfamily: null };

describe('按物理门户核对官网职能', () => {
  it('所有字典都有实际入口、唯一编号，二级方向必须归属于声明的一级', () => {
    const used = new Set<string>();
    for (const { sources } of catalog) {
      for (const source of sources) {
        if (source.supportStatus === 'blocked') continue;
        const key = source.adapterKey;
        const { adapter } = registry.resolve(key, source.config);
        if (!adapter.categoryId || key === 'honor.campus') {
          expect(adapter.categories, key).toBeUndefined();
          continue;
        }
        expect(adapter.categories?.length, key).toBeGreaterThan(0);
        const seen = new Set<string>();
        for (const [id, name, family, subfamily] of adapter.categories ?? []) {
          expect(id.trim(), key).toBeTruthy();
          expect(name.trim(), key).toBeTruthy();
          expect(seen.has(id), key).toBe(false);
          seen.add(id);
          for (const target of [family].flat()) expect(canonicalJobFamilies).toContain(target);
          if (subfamily)
            expect(jobDirections).toContainEqual(
              expect.objectContaining({ family, name: subfamily }),
            );
        }
        used.add(key);
      }
    }
    expect(used).toEqual(new Set(officialCategories.keys()));
  });

  it('中微直接查询设备研发与综合桶，保留官网 0，不按查询条件推断单条职能', () => {
    const { adapter } = registry.resolve('amec.social', {});
    const ids = selectCategoryIds(adapter, ['研发']);
    expect(ids).toEqual(expect.arrayContaining(['0', '237249', '245502', '252817']));
    expect(ids).not.toContain('241209');
    expect(sourceTaxonomy({ ...adapter, categoryId: () => null }, {}, neutral).jobFamily).toBe(
      '其他',
    );
    expect(normalizeJobTaxonomy('刻蚀设备研发工程师')).toEqual({
      jobFamily: '研发',
      jobSubfamily: '半导体设备研发',
    });
  });

  it('腾讯使用子类编号，北森保留门户编号，大易保留整条路径', () => {
    const qq = selectCategoryIds(registry.resolve('tencent.intern', {}).adapter, ['研发']);
    expect(qq).toEqual(expect.arrayContaining(['75', '93', '751']));
    expect(qq).not.toContain('2');
    expect(selectCategoryIds(registry.resolve('vivo.campus', {}).adapter, ['研发'])).toEqual(['3']);
    expect(selectCategoryIds(registry.resolve('sunwoda.campus', {}).adapter, ['研发'])).toEqual([
      '9',
    ]);
    expect(selectCategoryIds(registry.resolve('horizon.intern', {}).adapter, ['研发'])).toEqual([
      '0/1227/100702/100602',
      '0/1227/100702/100603',
      '0/1227/100702/100604',
    ]);
  });

  it('单选不截断，目标缺失、包含其他或父类已覆盖全量时不限制查询', () => {
    const { adapter } = registry.resolve('xiaohongshu.social', {});
    expect(selectCategoryIds(adapter, ['研发'])).toBeUndefined();
    expect(selectCategoryIds(adapter, ['销售'])).toEqual(['non_tech']);
    const vivo = registry.resolve('vivo.campus', {}).adapter;
    expect(selectCategoryIds(vivo, ['研发', '质量'])).toBeUndefined();
    expect(selectCategoryIds(vivo, ['研发', '其他'])).toBeUndefined();
    expect(
      selectCategoryIds(registry.resolve('cngr.social', {}).adapter, ['研发']),
    ).toBeUndefined();
  });

  it('飞书父类覆盖下级时不重复发送，下级映射仍供本地使用', () => {
    const { adapter } = registry.resolve('xpeng.campus', {});
    const ids = selectCategoryIds(adapter, ['研发']);
    expect(ids).toContain('6791698585114724616');
    expect(ids).not.toContain('6791697805082708231');
    expect(
      sourceTaxonomy(adapter, { job_category: { id: '6791697805082708231' } }, neutral),
    ).toEqual({ jobFamily: '研发', jobSubfamily: '算法' });
    expect(normalizeJobTaxonomy('NLP算法工程师').jobSubfamily).toBe('自然语言处理');
    expect(normalizeJobTaxonomy('视频编解码工程师').jobSubfamily).toBe('视频编解码');
  });

  it('映射按编号或官网名称补充二级，保留明确标题，歧义及未知分类不猜测', () => {
    const adapter = {
      ...registry.resolve('amec.social', {}).adapter,
      categoryId: (raw: unknown) => raw as string | string[],
    };
    for (const key of ['237249', '社招-MOCVD设备研发']) {
      expect(sourceTaxonomy(adapter, key, neutral)).toEqual({
        jobFamily: '研发',
        jobSubfamily: '半导体设备研发',
      });
      expect(sourceTaxonomy(adapter, key, { ...neutral, title: '产品经理' }).jobFamily).toBe(
        '产品',
      );
    }
    for (const keys of [['237249', '241209'], ['237249', 'unknown'], ['0']])
      expect(sourceTaxonomy(adapter, keys, neutral).jobFamily).toBe('其他');
  });
});
