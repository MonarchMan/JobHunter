import { expect, it } from 'vitest';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { resolveAppConfig, resolveBootstrapConfig } from '@jobhunter/common/config/index';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { parseId } from '@jobhunter/common/domain';
import { ExtensionService } from '@jobhunter/recruitment/extensions';
import { SqliteExtensionPreferences } from '@jobhunter/recruitment/persistence/extension-preferences';
import { SqliteSyncRepository } from '@jobhunter/recruitment/persistence/sync-repository';
import { SqlitePlatformRepository } from '@jobhunter/recruitment/persistence/platform-repository';
import { overlappingIndustries } from '../../../packages/recruitment/test/fixtures/industry-packages.js';
import { createLocalWebContainer } from '../src/server/container.js';
import { firstPartyIndustryPackages } from '@jobhunter/recruitment/catalog-data';

/** 两个 SQLite 连接分别模拟 Web 和 Worker，校验精确到物理来源的启停与事务回滚。 */
it('共享来源保留另一行业的许可，旧数据与来源开关保持可用', async () => {
  const root = await createTemporaryDataRoot('jh-extensions-');
  const packages = overlappingIndustries().map((industry) => industry.manifest);
  const config = resolveAppConfig({
    bootstrap: resolveBootstrapConfig({
      cli: { dataRoot: root.path },
      environment: {},
      cwd: root.path,
    }),
    environment: {},
  });
  const web = createLocalWebContainer(config, { sourcePackages: packages });
  const worker = openSqliteDatabase({ dataRoot: root.path });
  try {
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
    expect(webSources.list().find((source) => source.id === unique.id)?.extensionDisabled).toBe(
      true,
    );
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
  } finally {
    worker.close();
    web.close();
    await root.cleanup();
  }
});

it('按启用行业组合职位类别并保留公共方向', async () => {
  const root = await createTemporaryDataRoot('jh-extension-job-directions-');
  const config = resolveAppConfig({
    bootstrap: resolveBootstrapConfig({
      cli: { dataRoot: root.path },
      environment: {},
      cwd: root.path,
    }),
    environment: {},
  });
  const web = createLocalWebContainer(config, { sourcePackages: firstPartyIndustryPackages });
  try {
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
  } finally {
    web.close();
    await root.cleanup();
  }
});
