import { expect, it, vi } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { seedSourceCatalog } from '../src/persistence/source-catalog-seed.js';
import { SqliteWebSourceRepository } from '../src/persistence/web-source-repository.js';
import { composeSourceRuntime } from '../src/sources/catalog/runtime.js';
import { fixtureIndustry } from './fixtures/industry-packages.js';

it('分离轻量目录、当前页诊断与跨页同步范围', async () => {
  const root = await createTemporaryDataRoot('web-source-page-');
  const database = openSqliteDatabase({ dataRoot: root.path });
  try {
    const { catalog } = composeSourceRuntime([
      fixtureIndustry('energy', 70),
      fixtureIndustry('manufacturing', 71),
      fixtureIndustry('shipping', 72),
      fixtureIndustry('storage', 73),
    ]);
    seedSourceCatalog(database.client, catalog);
    const aliases = database.client.prepare('UPDATE companies SET aliases_json = ? WHERE slug = ?');
    aliases.run(JSON.stringify(['Power Grid', '能源', 'Shared']), 'energy');
    aliases.run(JSON.stringify(['Shared']), 'manufacturing');
    aliases.run(JSON.stringify(['Shared']), 'shipping');
    const channelId = (slug: string): string => {
      const id = catalog.find((entry) => entry.company.slug === slug)?.channel.id;
      if (!id) throw new Error(`夹具中缺少渠道：${slug}`);
      return id;
    };
    const hiddenSource = catalog.find((entry) => entry.company.slug === 'storage')?.sources[0];
    if (!hiddenSource) throw new Error('夹具中缺少隐藏物理来源');
    const repository = new SqliteWebSourceRepository(
      database.client,
      () => ({
        blockedChannels: new Set([channelId('shipping')]),
        blockedSources: new Set([hiddenSource.id]),
        blockedCompanies: new Set(),
      }),
      catalog,
    );
    const original = repository.listChannels();
    const queries = vi.spyOn(database.client, 'prepare');

    // 1、平台页使用的公司计数与全部同步入口均不读取运行历史或调度。
    expect(repository.countVisibleCompanies()).toBe(3);
    expect(repository.listSyncableChannelIds()).toEqual([
      channelId('energy'),
      channelId('manufacturing'),
    ]);
    for (const [sql] of queries.mock.calls) {
      expect(sql).not.toMatch(/\b(?:tasks|application_settings)\b/i);
    }
    queries.mockClear();

    // 2、分页不能改变卡片数据或把跨页渠道从同步范围中去掉。
    expect(repository.listCompanyChannels(0, 1)).toEqual(original.slice(0, 1));
    expect(repository.listCompanyChannels(1, 2)).toEqual(original.slice(1));
    expect(repository.listCompanyChannels(3, 1)).toEqual([]);
    const historyReads = queries.mock.calls.filter(([sql]) => /\bFROM tasks\b/i.test(sql));
    expect(historyReads).toHaveLength(2);
    for (const [sql] of historyReads) {
      expect(sql).toContain('WHERE source.company_id IN');
    }
    expect(queries.mock.calls.some(([sql]) => /\bjobs\b/i.test(sql))).toBe(false);
    queries.mockRestore();

    // 3、分页与全部同步共用行业、名称和别名条件，批量操作不能回退到未筛选的目录。
    expect(repository.countVisibleCompanies('GY')).toBe(1);
    expect(repository.listCompanyChannels(0, 1, 'power')).toEqual(original.slice(0, 1));
    expect(repository.countVisibleCompanies('SHARED')).toBe(2);
    expect(repository.listCompanyChannels(1, 1, 'shared')).toEqual(original.slice(1, 2));
    expect(repository.countVisibleCompanies('不存在')).toBe(0);
    expect(repository.listCompanyChannels(0, 10, '不存在')).toEqual([]);
    const industry = [channelId('manufacturing'), channelId('shipping')];
    expect(repository.countVisibleCompanies('SHARED', industry)).toBe(1);
    expect(repository.listCompanyChannels(0, 1, 'shared', industry)).toEqual(original.slice(1, 2));
    expect(repository.listCompanyChannels(1, 1, 'shared', industry)).toEqual([]);
    expect(repository.countVisibleCompanies('', [])).toBe(0);
    expect(repository.listCompanyChannels(0, 10, '', [])).toEqual([]);
    expect(repository.listSyncableChannelIds('', [])).toEqual([]);
    expect(repository.listSyncableChannelIds('power', industry)).toEqual([]);
    expect(repository.listSyncableChannelIds('SHARED', industry)).toEqual([
      channelId('manufacturing'),
    ]);
    expect(repository.listSyncableChannelIds('shared')).toEqual([
      channelId('energy'),
      channelId('manufacturing'),
    ]);

    // 4、手动停用仍显示在目录，但不能提交全部同步。
    database.client
      .prepare('UPDATE source_channels SET enabled = 0 WHERE id = ?')
      .run(channelId('manufacturing'));
    expect(repository.countVisibleCompanies()).toBe(3);
    expect(repository.listSyncableChannelIds()).toEqual([channelId('energy')]);

    // 5、统计沿用公司目录可见性，手动停用渠道仍可查看已有职位。
    for (const entry of catalog) {
      const source = entry.sources[0];
      if (!source) throw new Error('夹具缺少物理来源');
      const counts = repository.jobCounts(parseId(source.id, 'JobSource'));
      if (entry.company.slug === 'shipping' || entry.company.slug === 'storage') {
        expect(counts).toBeNull();
      } else {
        expect(counts).toEqual({ total: 0, active: 0, stale: 0, closed: 0 });
      }
    }
  } finally {
    database.close();
    await root.cleanup();
  }
});
