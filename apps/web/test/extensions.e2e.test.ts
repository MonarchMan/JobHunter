import { webFixture } from './fixtures/web.js';
import { expect, it, describe, vi } from 'vitest';
import { parseId, SystemIdGenerator, utcInstant } from '@jobhunter/common/domain';
import { ExtensionService } from '@jobhunter/recruitment/extensions';
import { SqliteExtensionPreferences } from '@jobhunter/recruitment/persistence/extension-preferences';
import { SqliteSyncRepository } from '@jobhunter/recruitment/persistence/sync-repository';
import { SqlitePlatformRepository } from '@jobhunter/recruitment/persistence/platform-repository';
import {
  overlappingIndustries,
  fixtureIndustry,
} from '../../../packages/recruitment/test/fixtures/industry-packages.js';
import { firstPartyIndustryPackages } from '@jobhunter/recruitment/catalog-data';
import { composeSourceRuntime } from '@jobhunter/recruitment/source-runtime';
import { JobSyncService } from '@jobhunter/recruitment/sync/job-sync-service';
import { SqliteUnitOfWork } from '@jobhunter/recruitment/persistence/unit-of-work';
import { readOfficialSources } from '../src/server/official-sources.js';

/** 两个 SQLite 连接分别模拟 Web 和 Worker，校验精确到物理来源的启停与事务回滚。 */
it('共享来源保留另一行业的许可，旧数据与来源开关保持可用', async () => {
  const worker = await webFixture();
  const packages = overlappingIndustries().map((industry) => industry.manifest);
  const web = worker.open({ sourcePackages: packages });
  const prefs = new SqliteExtensionPreferences(worker.client);
  const extensions = new ExtensionService(prefs, packages);
  const sync = new SqliteSyncRepository(worker.client, () => extensions.blockedSources());
  const { extensions: workspace, webSources } = web.services;
  expect(workspace.list()).toHaveLength(6);
  expect(() => {
    workspace.set('industry.unknown', false);
  }).toThrow();
  const original = webSources.list();
  const shared = original.find((source) => source.adapterKey === 'didi.campus');
  const unique = original.find((source) => source.adapterKey !== 'didi.campus');
  if (!shared || !unique) throw new Error('测试行业需要共享来源与专属来源。');
  workspace.set('industry.smart-auto', false);
  expect(webSources.listChannels()).toMatchObject([
    { companyName: '滴滴', sources: [{ id: shared.id }] },
  ]);
  expect(webSources.list().find((source) => source.id === unique.id)?.extensionDisabled).toBe(true);
  expect(sync.getSource(parseId(shared.id, 'JobSource'))?.extensionDisabled).toBeUndefined();
  expect(sync.getSource(parseId(unique.id, 'JobSource'))).toMatchObject({
    enabled: false,
    extensionDisabled: true,
  });
  workspace.set('industry.internet-technology', false);
  expect(webSources.listChannels()).toEqual([]);
  expect(sync.getSource(parseId(shared.id, 'JobSource'))?.extensionDisabled).toBe(true);
  workspace.set('industry.smart-auto', true);
  expect(
    webSources.listChannels().flatMap((channel) => channel.sources.map(({ id }) => id)),
  ).toEqual(original.map(({ id }) => id));
  expect(
    webSources.list().map((source) => [source.id, source.enabled, source.effectiveEnabled]),
  ).toEqual(original.map((source) => [source.id, source.enabled, source.effectiveEnabled]));
  expect(() => {
    prefs.set('platform.boss', false, () => {
      throw new Error('rollback');
    });
  }).toThrow('rollback');
  expect(prefs.platform('boss')).toEqual({ enabled: true, epoch: 0 });
  const connection = new SqlitePlatformRepository(worker.client, 'boss');
  const generation = connection.reset(Date.now());
  connection.setStatus(generation, 'connected', Date.now());
  workspace.set('platform.boss', false);
  workspace.set('platform.boss', false);
  expect(workspace.list().find((item) => item.id === 'platform.boss')?.stopping).toBe(true);
  expect(
    worker.client
      .prepare("SELECT private_state FROM tasks WHERE task_type='platform.boss'")
      .pluck()
      .all()
      .map((value) => JSON.parse(String(value)) as unknown),
  ).toEqual([{ action: 'disconnect', generation }]);
  connection.setStatus(generation, 'disconnected', Date.now());
  expect(workspace.list().find((item) => item.id === 'platform.boss')?.stopping).toBe(false);
  expect(prefs.platform('boss')).toEqual({ enabled: false, epoch: 1 });
  expect(() =>
    web.services.boss.mutate({
      idempotencyToken: crypto.randomUUID(),
      command: { action: 'connect', profileSearch: true },
    }),
  ).toThrow('该平台扩展已禁用');
  expect(web.services.liepin.snapshot().extensionDisabled).toBeUndefined();
});

it('按启用行业组合职位类别并保留公共方向', async () => {
  const web = (await webFixture()).open();
  const { extensions } = web.services;
  const enableOnly = (enabled: readonly string[]): void => {
    const selected = new Set(enabled);
    for (const item of extensions.list())
      if (item.kind === 'industry') extensions.set(item.id, selected.has(item.id));
  };

  enableOnly(['industry.internet-technology']);
  const internet = extensions.enabledJobSubfamilies();
  expect(internet).toEqual(expect.arrayContaining(['后端', '算法', '软件测试', '游戏开发']));
  expect(internet).not.toContain('模型预训练');
  expect(new Set(internet).size).toBe(internet.length);

  enableOnly(['industry.internet-technology', 'industry.artificial-intelligence']);
  expect(extensions.enabledJobSubfamilies()).toEqual(
    expect.arrayContaining(['后端', '软件测试', '模型预训练', 'AI 基础设施']),
  );

  enableOnly(['industry.artificial-intelligence']);
  const ai = extensions.enabledJobSubfamilies();
  expect(ai).toEqual(expect.arrayContaining(['后端', '模型预训练']));
  expect(ai).not.toContain('软件测试');

  enableOnly([]);
  expect(extensions.enabledJobSubfamilies()).toEqual([]);
});

describe('host industry selection', () => {
  it('全部同步覆盖选中行业的所有分页，排除其他启用行业', async () => {
    const { services } = (await webFixture()).open();
    const keys = ['smart-manufacturing', 'smart-auto'];
    for (const key of [...keys, 'internet-technology'])
      services.extensions.set(`industry.${key}`, true);
    const { channelIds, sourcePage } = readOfficialSources(services, {
      industry: keys.join(','),
      pageSize: '3',
      pageRows: '3',
      page: '2',
    });
    const selected = new Set(services.extensions.sourceIndustryFilter(keys).channelIds);
    const all = services.webSources.listSyncableChannelIds();
    expect(sourcePage.current).toBe(2);
    expect(channelIds.length).toBeGreaterThan(sourcePage.pageSize);
    expect(channelIds.length).toBeLessThan(all.length);
    expect(channelIds).toEqual(all.filter((id) => selected.has(id)));
  });
  it('目录新增成员后保留已有行业、招聘类型和手动停用偏好', async () => {
    const db = await webFixture();
    const internet = 'industry.internet-technology';
    const previous = db.open({
      sourcePackages: firstPartyIndustryPackages.map((pack) => ({
        ...pack,
        companies: pack.companies.filter((member) => member.key !== 'honor'),
      })),
    }).services;
    previous.settings.update({
      sourceSyncChannel: 'campus',
      sourceCategoryFilterEnabled: false,
      sourceAutomationEnabled: false,
      sourceAutomationFrequency: 'daily',
      sourceAutomationTime: '03:00',
      automaticRuleScoringEnabled: false,
      automaticModelScoringEnabled: false,
      automaticAdviceEnabled: false,
      defaultJobSort: 'published_desc',
      rememberJobFilters: false,
      aiStreamOutputEnabled: true,
    });
    const tencent = '018f0000-0000-7000-8200-000000010102';
    previous.webSources.mutateChannel({ kind: 'enable', channelId: tencent, enabled: false });
    previous.extensions.set(internet, false);
    const { settings, webSources, extensions } = db.open().services;
    const channel = (
      slug: string,
    ): ReturnType<typeof webSources.listChannels>[number] | undefined =>
      webSources.listChannels().find((row) => row.slug === slug);
    expect(settings.get().sourceSync.channel).toBe('campus');
    expect(channel('honor-campus')).toBeUndefined();
    extensions.set(internet, true);
    expect(channel('honor-campus')?.enabled).toBe(true);
    expect(channel('tencent-campus')?.enabled).toBe(false);
  });
  it('已启用的行业共享公司，重复筛选也只展示一次', async () => {
    const web = (await webFixture()).open();
    const { extensions, webSources } = web.services;
    // 两个所有者任意一个启用就保留三类渠道，仅当全部关闭时隐藏。
    for (const [original, added, company] of [
      ['smart-manufacturing', 'embodied-intelligence', '宇树科技'],
      ['internet-technology', 'gaming', '米哈游'],
    ] as const) {
      const channels = (): ReturnType<typeof webSources.listChannels> =>
        webSources.listChannels().filter((row) => row.companyName === company);
      const filtered = (industry: string): ReturnType<typeof readOfficialSources> =>
        readOfficialSources(web.services, { industry, q: company });
      // 共享公司在停用行业的定向链接中不可见，合并已启用的归属后仅占一个名额。
      expect(filtered(added).sourcePage.total).toBe(0);
      extensions.set(`industry.${added}`, true);
      expect(channels()).toHaveLength(3);
      const combined = filtered(`${original},${added},${original}`);
      expect(combined.sourcePage.total).toBe(1);
      expect(combined.companies).toHaveLength(1);
      expect(combined.companies[0]?.[1]).toHaveLength(3);
      const companyIds = new Set(channels().map((row) => row.id));
      expect(combined.channelIds).toEqual(
        webSources.listSyncableChannelIds().filter((id) => companyIds.has(id)),
      );
      expect(combined.search).toBe(filtered(`${added},${original}`).search);
      extensions.set(`industry.${original}`, false);
      expect(channels()).toHaveLength(3);
      expect(filtered(original).companies).toEqual([]);
      expect(filtered(original).channelIds).toEqual([]);
      expect(filtered(added).sourcePage.total).toBe(1);
      extensions.set(`industry.${added}`, false);
      expect(channels()).toEqual([]);
      extensions.set(`industry.${original}`, true);
      expect(channels()).toHaveLength(3);
    }
  });
  it('新能源行业默认关闭，启用后按期限展示人工链接', async () => {
    const { extensions, webSources } = (await webFixture()).open().services;
    const item = extensions.list().find((extension) => extension.id === 'industry.new-energy');
    expect(item?.enabled).toBe(false);
    const source = (): ReturnType<typeof webSources.list>[number] | undefined =>
      webSources.list().find((entry) => entry.adapterKey === 'sunwoda.campus');
    const visibleCompanies = (): Set<string> =>
      new Set(webSources.listChannels().map((channel) => channel.companyName));
    const before = visibleCompanies();
    expect(before.has('欣旺达')).toBe(false);
    expect(source()?.extensionDisabled).toBe(true);
    extensions.set('industry.new-energy', true);
    expect(source()?.extensionDisabled).toBeFalsy();
    expect(visibleCompanies()).toEqual(new Set([...before, ...(item?.values ?? [])]));
    expect(webSources.companyNames()).toContain('欣旺达');
    // 固定当前时刻验证展示边界，日期跨年和服务进程所在时区不影响结果。
    const readingTime = vi.spyOn(Date, 'now');
    try {
      readingTime.mockReturnValue(Date.parse('2026-12-03T12:00:00+08:00'));
      const bySlug = new Map(webSources.listChannels().map((row) => [row.slug, row]));
      // 官网共用列表、北森和大易的实习卡片均可展示人工入口，且不新增同步来源。
      for (const slug of ['ecoflow-intern', 'cosmx-intern', 'eve-intern']) {
        const channel = bySlug.get(slug);
        expect(channel?.sources).toEqual([]);
        expect(channel?.links).toHaveLength(1);
        expect(channel?.links?.[0]?.url).toMatch(/^https:/);
      }
      readingTime.mockReturnValue(Date.parse('2026-12-31T23:59:59.999+08:00'));
      const channels = webSources.listChannels().filter((row) => row.companyName === '清陶');
      expect(channels.find((row) => row.channel === 'social')).toMatchObject({
        sources: [],
        supportStatus: 'blocked',
        healthStatus: 'unknown',
        links: [{ label: '前程无忧社招职位' }],
      });
      expect(channels.find((row) => row.channel === 'campus')?.links).toBeUndefined();
      readingTime.mockReturnValue(Date.parse('2027-01-01T00:00:00+08:00'));
      expect(
        webSources.listChannels().find((row) => row.slug === 'qingtao-social')?.links,
      ).toBeUndefined();
    } finally {
      readingTime.mockRestore();
    }
    extensions.set('industry.new-energy', false);
    expect(source()?.extensionDisabled).toBe(true);
    expect(visibleCompanies()).toEqual(before);
    expect(webSources.companyNames()).not.toContain('欣旺达');
  });
  it('shows a newly composed industry through the unchanged source, job list and detail services', async () => {
    const database = await webFixture();
    const packages = [fixtureIndustry('manufacturing', 80)];
    const composition = composeSourceRuntime(packages);
    const web = database.open({ sourcePackages: packages.map((value) => value.manifest) });
    const sources = web.services.webSources.list();
    expect(sources).toHaveLength(1);
    const source = sources[0];
    if (!source) throw new Error('Missing new industry source');
    const service = new JobSyncService({
      uow: new SqliteUnitOfWork(database.client),
      registry: composition.registry,
      http: {
        request: () => Promise.reject(new Error('Offline fixture must not use the network')),
      },
      clock: { now: () => utcInstant(Date.now()) },
      ids: new SystemIdGenerator(),
      options: { normalizerVersion: 'normalize-v1' },
    });
    await expect(
      service.run(
        { sourceId: parseId(source.id, 'JobSource'), trigger: 'manual' },
        new AbortController().signal,
      ),
    ).resolves.toMatchObject({ status: 'succeeded' });
    const page = web.services.jobs.list({ page: 1, companies: ['manufacturing'] });
    expect(page.total).toBe(1);
    const job = page.items[0];
    if (!job) throw new Error('Missing synchronized job');
    expect(web.services.jobs.show(job.id)).toMatchObject({
      companyName: 'manufacturing',
      title: 'manufacturing工程实习生',
    });
    expect(web.services.webSources.list()[0]?.healthStatus).toBe('healthy');
    web.services.extensions.set('industry.manufacturing', false);
    expect(web.services.webSources.listChannels()).toEqual([]);
    expect(web.services.jobs.list({ page: 1 }).total).toBe(1);
    expect(() => database.open({ sourcePackages: [] })).toThrow(/Source plugin unavailable/);
  });
  it('does not replace an empty host selection with built-in sources', async () => {
    const web = (await webFixture()).open({ sourcePackages: [] });
    expect(web.services.webSources.list()).toEqual([]);
  });
});
