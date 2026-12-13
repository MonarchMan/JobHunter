import { describe, expect, it } from 'vitest';
import { collectDiscovery, discoverNumberedPages } from '@jobhunter/recruitment/source-contracts';

/** 以独立样本模拟原始页长，未预期的下一页请求直接失败。 */
function scan(
  pages: (string | null)[][],
  maximum = 1000,
  navigation?: boolean[],
): ReturnType<typeof collectDiscovery> {
  return collectDiscovery(
    discoverNumberedPages(
      new AbortController().signal,
      2,
      (page) => {
        const rows = pages[page - 1];
        if (!rows) throw new Error('Unexpected page');
        return Promise.resolve({
          total: page === 1 ? 1 : 7,
          ...(navigation ? { hasNext: navigation[page - 1] === true } : {}),
          jobs: rows.map((id) =>
            id ? { externalJobId: id, sourceUrl: 'https://example.com/', raw: { id } } : null,
          ),
        });
      },
      maximum,
    ),
  );
}

describe('官网分页证据', () => {
  it('重叠页和参考总数变化不影响后续职位，实际空页才结束满页列表', async () => {
    expect(await scan([['a', 'b'], ['b', 'c'], ['a', 'b'], []])).toMatchObject({
      ids: ['a', 'b', 'c'],
      completion: {
        coverage: 'complete',
        pages: 4,
        diagnostics: { duplicateIds: 3, totalChanged: true, absenceReliable: false },
      },
    });
  });
  it('相邻满页乱序重复、截断与缺失身份分别提供证据', async () => {
    expect(
      (
        await scan([
          ['a', 'b'],
          ['b', 'a'],
        ])
      ).completion.diagnostics?.reason,
    ).toBe('pagination_not_advanced');
    expect((await scan([['a', 'b']], 1)).completion.diagnostics?.reason).toBe(
      'maximum_pages_reached',
    );
    expect(await scan([['a', null], ['b']])).toMatchObject({
      ids: ['a', 'b'],
      completion: {
        coverage: 'partial',
        diagnostics: { reason: 'missing_job_identity', absenceReliable: false },
      },
    });
  });
  it('官网明确的下一页和末页标记优先于页长', async () => {
    expect(await scan([['a'], ['b', 'c']], 2, [true, false])).toMatchObject({
      ids: ['a', 'b', 'c'],
      completion: { coverage: 'complete', pages: 2 },
    });
  });
});
