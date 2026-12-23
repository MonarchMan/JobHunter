import { describe, expect, it, vi } from 'vitest';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { resolveAppConfig, resolveBootstrapConfig } from '@jobhunter/common/config/index';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { parseId, SystemIdGenerator, utcInstant } from '@jobhunter/common/domain';
import { firstPartyIndustryPackages } from '@jobhunter/recruitment/catalog-data';
import { composeSourceRuntime } from '@jobhunter/recruitment/source-runtime';
import { JobSyncService } from '@jobhunter/recruitment/sync/job-sync-service';
import { SqliteUnitOfWork } from '@jobhunter/recruitment/persistence/unit-of-work';
import { fixtureIndustry } from '../../../packages/recruitment/test/fixtures/industry-packages.js';
import { createLocalWebContainer } from '../src/server/container.js';
import { readOfficialSources } from '../src/server/official-sources.js';
import { sourceName } from '../app/sources/source-name.js';

describe('host industry selection', () => {
  it('同版本插件补齐五家企业，保留旧库的行业开关、渠道偏好和手动停用状态', async () => {
    const root = await createTemporaryDataRoot('jh-web-industry-upgrade-');
    const config = resolveAppConfig({
      bootstrap: resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      }),
      environment: {},
    });
    const added = new Set(['honor', 'lenovo', 'transsion', 'insta360', 'roborock']);
    const internet = 'industry.internet-technology';
    const manufacturing = 'industry.smart-manufacturing';
    try {
      // 1、用新增企业前的清单创建用户库，保存和默认值不同的设置。
      const previous = createLocalWebContainer(config, {
        sourcePackages: firstPartyIndustryPackages.map((pack) => ({
          ...pack,
          companies: pack.companies.filter((member) => !added.has(member.key)),
        })),
      });
      try {
        const { settings, webSources, extensions } = previous.services;
        settings.update({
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
        const channel = webSources.listChannels().find((row) => row.slug === 'tencent-campus');
        if (!channel) throw new Error('旧目录缺少腾讯校招');
        webSources.mutateChannel({ kind: 'enable', channelId: channel.id, enabled: false });
        extensions.set(internet, false);
      } finally {
        previous.close();
      }
      // 2、使用完整目录重启。关闭的行业不展示新成员，多个入口仍然归入同一渠道。
      const current = createLocalWebContainer(config);
      try {
        const { settings, webSources, extensions } = current.services;
        const names = ['荣耀', '联想', '传音', '影石', '石头科技'];
        const channels = (): ReturnType<typeof webSources.listChannels> =>
          webSources.listChannels().filter((row) => names.includes(row.companyName));
        expect(settings.get().sourceSync.channel).toBe('campus');
        expect(new Set(channels().map((row) => row.companyName))).toEqual(
          new Set(['影石', '石头科技']),
        );
        extensions.set(internet, true);
        const rows = channels();
        expect(rows.flatMap((row) => row.sources)).toHaveLength(18);
        for (const name of names) {
          const company = rows.filter((row) => row.companyName === name);
          expect(company.map((row) => row.channel).sort()).toEqual(['campus', 'intern', 'social']);
          for (const row of company) expect(row.supportStatus, row.slug).toBe('supported');
        }
        expect(
          webSources.listChannels().find((row) => row.slug === 'tencent-campus')?.enabled,
        ).toBe(false);
        extensions.set(manufacturing, false);
        expect(channels()).toHaveLength(9);
      } finally {
        current.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  it('七个新增行业默认关闭，独立启停时共享公司只显示一份渠道', async () => {
    const root = await createTemporaryDataRoot('jh-web-industry-expansion-');
    const config = resolveAppConfig({
      bootstrap: resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      }),
      environment: {},
    });
    const web = createLocalWebContainer(config);
    try {
      const { extensions, webSources } = web.services;
      const expected = [
        ['artificial-intelligence', '人工智能', 15, '深度求索'],
        ['embodied-intelligence', '具身智能', 15, '银河通用机器人'],
        ['fintech', '金融科技', 10, '东方财富'],
        ['telecom', '通信', 10, '新华三'],
        ['gaming', '游戏', 15, '莉莉丝游戏'],
        ['banking', '银行', 13, '北京银行'],
        ['quant-securities', '量化与证券', 12, '磐松资产'],
      ] as const;
      const visible = (): Set<string> =>
        new Set(webSources.listChannels().map((row) => row.companyName));
      const before = visible();
      for (const [key, name, count, company] of expected) {
        const id = `industry.${key}`;
        const item = extensions.list().find((entry) => entry.id === id);
        expect(item).toMatchObject({ name, version: '0.1.0', enabled: false });
        expect(item?.values).toHaveLength(count);
        expect(item?.values).toContain(company);
        expect(before.has(company)).toBe(false);
        extensions.set(id, true);
        expect(visible()).toEqual(new Set([...before, ...(item?.values ?? [])]));
        extensions.set(id, false);
        expect(visible()).toEqual(before);
      }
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
        expect(combined.channelIds).toEqual(webSources.listSyncableChannelIds());
        expect(combined.search).toBe(filtered(`${added},${original}`).search);
        extensions.set(`industry.${original}`, false);
        expect(channels()).toHaveLength(3);
        expect(filtered(original).companies).toEqual([]);
        expect(filtered(added).sourcePage.total).toBe(1);
        extensions.set(`industry.${added}`, false);
        expect(channels()).toEqual([]);
        extensions.set(`industry.${original}`, true);
        expect(channels()).toHaveLength(3);
      }
    } finally {
      web.close();
      await root.cleanup();
    }
  });

  it('默认扩展展示接入矩阵中的 41 家新能源企业，并按插件启停其来源', async () => {
    const root = await createTemporaryDataRoot('jh-web-new-energy-');
    const config = resolveAppConfig({
      bootstrap: resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      }),
      environment: {},
    });
    const web = createLocalWebContainer(config);
    try {
      const { extensions, webSources } = web.services;
      const item = extensions.list().find((extension) => extension.id === 'industry.new-energy');
      expect(item).toMatchObject({ name: '新能源', version: '0.1.0', enabled: false });
      expect(item?.values).toHaveLength(41);
      expect(item?.values).toEqual(
        expect.arrayContaining(['宁德时代', '宁德新能源', '欣旺达', '锂威']),
      );
      const labels = Object.fromEntries(
        webSources
          .list()
          .filter((entry) =>
            [
              'eve.social',
              'eve.staff',
              'wanxiang.social',
              'wanxiang.social.project',
              'huayou.social',
              'huayou.blue-collar',
            ].includes(entry.adapterKey),
          )
          .map((entry) => [entry.adapterKey, sourceName(entry, 'social')]),
      );
      expect(labels).toEqual({
        'eve.social': '亿纬锂能社会招聘',
        'eve.staff': '亿纬锂能员工招聘',
        'wanxiang.social': '万向集团在聘岗位',
        'wanxiang.social.project': '万向集团社会招聘',
        'huayou.social': '华友钴业社会招聘·年薪制',
        'huayou.blue-collar': '华友钴业蓝领招聘·综合制',
      });
      const source = (): ReturnType<typeof webSources.list>[number] | undefined =>
        webSources.list().find((entry) => entry.adapterKey === 'sunwoda.campus');
      const visibleCompanies = (): Set<string> =>
        new Set(webSources.listChannels().map((channel) => channel.companyName));
      const before = visibleCompanies();
      expect(before.has('欣旺达')).toBe(false);
      expect(before.size).toBeGreaterThan(0);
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
        expect(bySlug.get('desay-hunan-campus')?.links).toMatchObject([
          { label: '2027 届校招网申' },
        ]);
        expect(bySlug.get('desay-hunan-social')?.links).toBeUndefined();
        readingTime.mockReturnValue(Date.parse('2026-12-26T00:00:00+08:00'));
        const vision = webSources.listChannels().filter((row) => row.companyName === '雄韬');
        expect(vision.find((row) => row.channel === 'campus')?.links).toBeUndefined();
        expect(vision.find((row) => row.channel === 'social')?.links).toHaveLength(1);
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
    } finally {
      web.close();
      await root.cleanup();
    }
  });

  it('shows a newly composed industry through the unchanged source, job list and detail services', async () => {
    const root = await createTemporaryDataRoot('jh-web-industry-');
    const packages = [fixtureIndustry('manufacturing', 80)];
    const composition = composeSourceRuntime(packages);
    const config = resolveAppConfig({
      bootstrap: resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      }),
      environment: {},
    });
    const web = createLocalWebContainer(config, {
      sourcePackages: packages.map((value) => value.manifest),
    });
    const database = openSqliteDatabase({ dataRoot: root.path });
    try {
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
      expect(() => createLocalWebContainer(config, { sourcePackages: [] })).toThrow(
        /Source plugin unavailable/,
      );
      expect(web.services.jobs.list({ page: 1 }).total).toBe(1);
    } finally {
      database.close();
      web.close();
      await root.cleanup();
    }
  });

  it('does not replace an empty host selection with built-in sources', async () => {
    const root = await createTemporaryDataRoot('jh-web-empty-industry-');
    const config = resolveAppConfig({
      bootstrap: resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      }),
      environment: {},
    });
    const web = createLocalWebContainer(config, { sourcePackages: [] });
    try {
      expect(web.services.webSources.list()).toEqual([]);
    } finally {
      web.close();
      await root.cleanup();
    }
  });
});
