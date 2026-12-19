import { resolveAppConfig, resolveBootstrapConfig } from '@jobhunter/common/config/index';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { expect, it } from 'vitest';
import { createLocalWebContainer } from '../../src/server/container.js';
import { createProductionTaskApplication } from '../../src/server/task-runtime.js';

it('Worker 和 Web 重复启动时保留手动停用并且不写目录和应用设置', async () => {
  const root = await createTemporaryDataRoot('source-restart-');
  const dataRoot = root.path;
  const bootstrap = resolveBootstrapConfig({ cli: { dataRoot }, environment: {}, cwd: dataRoot });
  const config = resolveAppConfig({ bootstrap, environment: {} });
  const channelId = '018f0000-0000-7000-8200-000000010101';
  try {
    // 1、用正式宿主初始化完整目录，再经 Web 关闭腾讯实习。任务引擎不领取任何任务。
    await createProductionTaskApplication({ dataRoot, periodicEnabled: false }).close();
    const web = createLocalWebContainer(config);
    try {
      expect(web.services.webSources.listSyncableChannelIds()).toContain(channelId);
      web.services.webSources.mutateChannel({ kind: 'enable', channelId, enabled: false });
    } finally {
      web.close();
    }

    // 2、监测隔离库中跨连接的实际写入，覆盖启动对账、同值 UPSERT 和计划游标。
    const database = openSqliteDatabase({ dataRoot });
    try {
      for (const table of ['companies', 'source_channels', 'job_sources', 'application_settings']) {
        for (const event of ['INSERT', 'UPDATE', 'DELETE']) {
          database.client.exec(`CREATE TRIGGER reject_${table}_${event} AFTER ${event} ON ${table}
            BEGIN SELECT RAISE(ABORT, 'unexpected ${event} on ${table}'); END;`);
        }
      }
      await createProductionTaskApplication({ dataRoot, periodicEnabled: false }).close();
      const restarted = createLocalWebContainer(config);
      try {
        expect(restarted.services.webSources.listSyncableChannelIds()).not.toContain(channelId);
        expect(
          restarted.services.webSources.listChannels().find((channel) => channel.id === channelId),
        ).toMatchObject({ enabled: false, sources: [{ enabled: true }] });
      } finally {
        restarted.close();
      }
    } finally {
      database.close();
    }
  } finally {
    await root.cleanup();
  }
});
