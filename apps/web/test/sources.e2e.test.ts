import { periodicConfigProjection } from '@jobhunter/common/persistence/periodic-config';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import { parseId, SystemIdGenerator, utcInstant } from '@jobhunter/common/domain';
import { HandlerRegistry, ScheduleService } from '@jobhunter/common/tasks';
import { SqliteSettingsStore } from '@jobhunter/recruitment/persistence/settings';
import { webSettingsMutationSchema, webSettingsSchema } from '@jobhunter/recruitment/contracts/web';
import { SqliteSyncRepository } from '@jobhunter/recruitment/persistence/sync-repository';
import { createSourceSyncTaskHandler } from '@jobhunter/recruitment/sync/job-sync-handler';
import { expect, it } from 'vitest';
import { webFixture } from './fixtures/web.js';
import { seedProfile } from './fixtures/database.js';
import { createProductionTaskApplication } from '../src/server/task-runtime.js';

// 腾讯实习只有一个物理来源，快手实习的两个入口共享同一计划。用例只检查入队。
const companyId = '018f0000-0000-7000-8000-000000000101';
const channelId = '018f0000-0000-7000-8200-000000010101';
const sourceId = '018f0000-0000-7000-8000-000000000211';
const primary = '018f0000-0000-7000-8000-000000000251';
const campus = '018f0000-0000-7000-8000-000000000252';
const defaults = {
  sourceSyncChannel: 'intern',
  sourceCategoryFilterEnabled: false,
  sourceAutomationEnabled: true,
  sourceAutomationFrequency: 'daily',
  sourceAutomationTime: '03:00',
  automaticRuleScoringEnabled: true,
  automaticModelScoringEnabled: false,
  automaticAdviceEnabled: false,
  defaultJobSort: 'updated_desc',
  rememberJobFilters: true,
  aiStreamOutputEnabled: true,
} as const;

/** 装配有目标岗位的用户和正式来源，保留重开 Web 的入口。 */
async function readyHost(): Promise<Awaited<ReturnType<typeof webFixture>>> {
  const db = await webFixture();
  seedProfile(db.client);
  return db;
}

it('does not enqueue due new-energy schedules while the plugin is disabled', async () => {
  const worker = await readyHost();
  const web = worker.open();
  const energy = web.services.sources.list().find((source) => source.slug === 'sunwoda-intern');
  if (!energy) throw new Error('测试目录缺少欣旺达实习来源。');
  const { client } = worker;
  const enabled = client.prepare(
    `SELECT enabled FROM ${periodicConfigProjection} WHERE schedule_key=?`,
  );
  const energyKey = `source.sync:${energy.id}`;
  const makeDue = client.prepare(
    `UPDATE application_settings
         SET value_json=json_set(value_json, '$.next_run_at', ?)
         WHERE key=?`,
  );
  const settings = new SqliteSettingsStore(client);
  const registry = new HandlerRegistry();
  registry.register(
    createSourceSyncTaskHandler({
      run: () => Promise.reject(new Error('本测试仅检查入队，不执行来源任务。')),
    }),
  );
  const day = 86_400_000;
  let now = utcInstant(Date.now() + day);
  const scheduler = new ScheduleService(
    {
      queue: new SqliteTaskRepository(client),
      clock: { now: () => now },
      ids: new SystemIdGenerator(),
    },
    registry,
  );

  for (const state of ['default-off', 'manually-off']) {
    // 1、先覆盖清单默认关闭；再验证用户启用后重新关闭。
    if (state === 'manually-off') {
      web.services.extensions.set('industry.new-energy', true);
      expect(enabled.get(energyKey)).toEqual({ enabled: 1 });
      web.services.extensions.set('industry.new-energy', false);
    }
    expect(enabled.get(energyKey)).toEqual({ enabled: 0 });
    expect(makeDue.run(now - 1, `task.periodic:${energyKey}`).changes).toBe(1);
    expect(makeDue.run(now - 1, `task.periodic:source.sync:${sourceId}`).changes).toBe(1);

    // 2、在应用渠道之后、完整对账之前轮询，重现旧实现误入队的窗口。
    settings.setSourceSyncChannel('intern', now);
    const published = scheduler.enqueueDue(1_000);
    expect(published.map(({ task }) => task.payload)).toContainEqual({
      sourceId,
      trigger: 'schedule',
    });
    expect(enabled.get(energyKey)).toEqual({ enabled: 0 });
    expect(published.map(({ task }) => task.payload)).not.toContainEqual({
      sourceId: energy.id,
      trigger: 'schedule',
    });
    now = utcInstant(now + day);
  }
});
it('requires a confirmed target role before queueing source sync', async () => {
  const container = (await webFixture()).open();
  expect(container.services.sources.isSyncReady()).toBe(false);
  expect(() =>
    container.services.webSources.mutate({
      kind: 'sync',
      sourceId,
      idempotencyToken: 'blocked-request',
    }),
  ).toThrow('请先在个人资料中确认目标岗位');
  expect(container.services.tasks.list().filter((task) => task.status === 'pending')).toEqual([]);
});
it('同渠道两个入口只发布一个同步任务', async () => {
  const db = await readyHost();
  const { webSources, settings, tasks } = db.open().services;
  const channelId = '018f0000-0000-7000-8200-000000011601';

  webSources.mutateChannel({
    kind: 'sync',
    channelId,
    idempotencyToken: 'fanout-request-token',
  });
  const syncs = tasks
    .list()
    .filter((task) => task.taskType === 'source.sync' && task.status === 'pending');
  expect(syncs.map((task) => task.payload)).toEqual([
    {
      sourceIds: expect.arrayContaining([primary, campus]) as unknown,
      trigger: 'manual',
    },
  ]);
  // 在任一入口更改计划都应作用于整个逻辑渠道。
  const schedule = (sourceId: string, cronExpression: string): void => {
    webSources.mutate({
      kind: 'schedule',
      sourceId,
      cronExpression,
      timezone: 'Asia/Shanghai',
      enabled: true,
    });
  };
  schedule(primary, '0 9 * * *');
  schedule(campus, '0 8 * * *');
  const plans = (): unknown[] => {
    return db.client
      .prepare(
        `SELECT payload_json FROM ${periodicConfigProjection}
            WHERE enabled=1 AND id IN (?,?)`,
      )
      .pluck()
      .all(primary, campus)
      .map((value) => JSON.parse(String(value)) as unknown);
  };
  expect(plans()).toEqual([{ sourceIds: [primary, campus], trigger: 'schedule' }]);
  // 共享计划的首个来源退出后，剩余来源立即接管；恢复后重新合并。
  webSources.mutate({ kind: 'enable', sourceId: primary, enabled: false });
  expect(plans()).toEqual([{ sourceId: campus, trigger: 'schedule' }]);
  webSources.mutate({ kind: 'enable', sourceId: primary, enabled: true });
  expect(plans()).toEqual([{ sourceIds: [primary, campus], trigger: 'schedule' }]);
  expect(settings.sourceScheduleOverrides()[channelId]?.cronExpression).toBe('0 8 * * *');
});
it('手动停用跨设置保存、招聘类型切换和重启生效，计划写入失败时一起回滚', async () => {
  const database = await readyHost();
  let services = database.open().services;
  const toggle = (enabled: boolean): unknown =>
    services.webSources.mutateChannel({ kind: 'enable', channelId, enabled });
  const channel = (): unknown =>
    services.webSources.listChannels().find((item) => item.id === channelId);
  const active = {
    enabled: true,
    sources: [{ enabled: true, effectiveEnabled: true, schedule: { enabled: true } }],
  };
  const disabled = {
    enabled: false,
    sources: [{ enabled: true, effectiveEnabled: false, schedule: { enabled: false } }],
  };
  // 1、在最后的计划写入阶段注入失败，确保开关、手动偏好和全局设置均未提交。
  expect(channel()).toMatchObject(active);
  database.client.exec(`CREATE TRIGGER reject_plan BEFORE UPDATE ON application_settings
          WHEN NEW.key='task.periodic:source.sync:${sourceId}'
          BEGIN SELECT RAISE(ABORT, 'schedule failure'); END;`);
  expect(() => toggle(false)).toThrow('schedule failure');
  expect(() => {
    services.webSources.saveSettings({
      companyId,
      channels: { [channelId]: { enabled: false } },
      collection: { [sourceId]: { requestIntervalMs: 6250 } },
    });
  }).toThrow('schedule failure');
  expect(new SqliteSettingsStore(database.client).get('sources.collectionOverrides')).toBeNull();
  expect(() => services.webSources.mutate({ kind: 'enable', sourceId, enabled: false })).toThrow(
    'schedule failure',
  );
  expect(() => services.settings.update({ ...defaults, sourceAutomationTime: '06:00' })).toThrow(
    'schedule failure',
  );
  expect(channel()).toMatchObject(active);
  expect(services.settings.get().sourceAutomation.time).toBe('03:00');
  expect(new SqliteSettingsStore(database.client).get('sources.disabledChannels')).toEqual([]);
  database.client.exec('DROP TRIGGER reject_plan');

  // 2、单个渠道停用后，其他实习渠道和切换后的校招正常工作。
  expect(toggle(false)).toMatchObject({ channel: disabled });
  services.settings.update(defaults);
  expect(channel()).toMatchObject(disabled);
  expect(services.webSources.listSyncableChannelIds()).not.toContain(channelId);
  services.settings.update({ ...defaults, sourceSyncChannel: 'campus' });
  expect(() => toggle(true)).toThrow('请先在设置中切换同步招聘渠道');
  services.settings.update(defaults);
  services = database.open().services;
  expect(channel()).toMatchObject(disabled);
  expect(toggle(true)).toMatchObject({ channel: active });
  expect(services.webSources.listSyncableChannelIds()).toContain(channelId);
});
it('defaults to internship sync and cancels pending work when the active channel changes', async () => {
  const { settings, webSources, sources, tasks, sourceSchedules } = (await readyHost()).open()
    .services;
  expect(settings.get()).toMatchObject({
    analysisModelAvailable: false,
    sourceSync: { channel: 'intern', categoryFilterEnabled: false },
    sourceAutomation: { enabled: true, frequency: 'daily', time: '03:00', weekday: 1 },
    matchingAutomation: { rulesEnabled: true, modelEnabled: false, adviceEnabled: false },
  });
  sources.enqueueSync({
    sourceIds: [parseId(sourceId, 'JobSource')],
    idempotencyToken: 'cancel-after-channel-change',
  });
  const update = {
    ...defaults,
    sourceSyncChannel: 'campus',
    sourceAutomationFrequency: 'weekly',
    sourceAutomationTime: '09:30',
    sourceAutomationEnabled: false,
  } as const;
  for (const name of ['automaticModelScoringEnabled', 'automaticAdviceEnabled']) {
    expect(() => settings.update({ ...update, [name]: true })).toThrow('请先配置职位分析模型。');
  }
  expect(settings.get().sourceSync.channel).toBe('intern');
  settings.update(update);
  sourceSchedules.reconcile();
  expect(tasks.list().find((task) => task.status === 'cancelled')?.status).toBe('cancelled');
  expect(webSources.list().find((source) => source.id === sourceId)?.schedule).toMatchObject({
    enabled: false,
    cronExpression: '30 9 * * 1',
  });
  expect(() =>
    webSources.mutate({
      kind: 'sync',
      sourceId,
      idempotencyToken: 'inactive-intern-source',
    }),
  ).toThrow('当前选择的同步招聘渠道');
  const activeChannelTasks = sources.enqueueChannelSync({
    channelIds: 'all',
    idempotencyToken: 'all-active-campus-channels',
  });
  expect(activeChannelTasks.length).toBeGreaterThan(0);
  const channelBySource = new Map(sources.list().map((source) => [source.id, source.channel]));
  const groups = activeChannelTasks.map(({ task }) => {
    const target = task.payload as { sourceId: string; sourceIds?: string[] };
    return target.sourceIds ?? [target.sourceId];
  });
  expect(
    groups.flat().every((id) => channelBySource.get(parseId(id, 'JobSource')) === 'campus'),
  ).toBe(true);
  expect(groups).toHaveLength(webSources.listSyncableChannelIds().length);
});
it('重复启动时保留用户偏好和目录，不写入相同的设置', async () => {
  const db = await webFixture();
  const start = async (): Promise<void> =>
    createProductionTaskApplication({ dataRoot: db.path, periodicEnabled: false }).close();
  await start();
  const web = db.open();
  expect(web.services.webSources.listSyncableChannelIds()).toContain(channelId);
  web.services.webSources.mutateChannel({ kind: 'enable', channelId, enabled: false });
  web.close();
  const { client } = db;
  // 2、监测隔离库中跨连接的实际写入，覆盖启动对账、同值 UPSERT 和计划游标。
  for (const table of ['companies', 'source_channels', 'job_sources', 'application_settings']) {
    for (const event of ['INSERT', 'UPDATE', 'DELETE']) {
      client.exec(`CREATE TRIGGER reject_${table}_${event} AFTER ${event} ON ${table}
            BEGIN SELECT RAISE(ABORT, 'unexpected ${event} on ${table}'); END;`);
    }
  }

  await start();
  const restarted = db.open();
  expect(restarted.services.webSources.listSyncableChannelIds()).not.toContain(channelId);
});
it('projects source state and persists idempotent actions and schedules', async () => {
  const db = await readyHost();
  const { webSources, sources, tasks } = db.open().services;
  db.client
    .prepare("UPDATE job_sources SET health_status='healthy',last_success_at=2 WHERE id=?")
    .run(sourceId);
  db.client
    .prepare(
      `INSERT INTO tasks(id,task_type,private_state,public_state,status,idempotency_key,attempt_count,available_at,created_at,started_at,finished_at)
VALUES('018f0000-0000-7000-8000-000000000301','source.sync',?,?,'succeeded','fixture',1,1,1,1,2)`,
    )
    .run(
      JSON.stringify({ sourceId, trigger: 'manual' }),
      JSON.stringify({
        scans: {
          [sourceId]: {
            status: 'succeeded',
            coverage: 'complete',
            stats: { created: 3, updated: 1 },
          },
        },
      }),
    );
  expect(webSources.list().find((source) => source.id === sourceId)).toMatchObject({
    healthStatus: 'healthy',
    lastSuccessAt: new Date(2).toISOString(),
    latestRun: {
      status: 'succeeded',
      coverage: 'complete',
      stats: { created: 3, updated: 1 },
    },
  });
  const request = { kind: 'sync', sourceId, idempotencyToken: 'source-request' } as const;
  expect(webSources.mutate(request)).toMatchObject({ task: { deduplicated: false } });
  expect(webSources.mutate(request)).toMatchObject({ task: { deduplicated: true } });
  expect(
    webSources.mutateChannel({ kind: 'sync', channelId, idempotencyToken: 'channel-token' }),
  ).toMatchObject({ tasks: [{ deduplicated: true }] });
  webSources.mutate({ kind: 'health', sourceId, idempotencyToken: 'health-request' });
  expect(
    tasks
      .list()
      .filter((task) => task.status === 'pending')
      .map((task) => task.taskType)
      .sort(),
  ).toEqual(['source.health-check', 'source.sync']);

  webSources.mutate({ kind: 'enable', sourceId, enabled: false });
  // 只有一个物理入口，停用后渠道总开关保留，Web 和 CLI 均不能再将其标记为有效。
  for (const service of [webSources, sources]) {
    expect(service.listChannels().find((channel) => channel.id === channelId)).toMatchObject({
      enabled: true,
      effectiveEnabled: false,
    });
  }
  expect(webSources.listSyncableChannelIds()).not.toContain(channelId);
  const schedule = {
    kind: 'schedule',
    sourceId,
    cronExpression: '0 9 * * *',
    timezone: 'Asia/Shanghai',
    enabled: true,
  } as const;
  webSources.mutate(schedule);
  const listed = webSources.list().find((source) => source.id === sourceId);
  expect(listed).toMatchObject({
    enabled: false,
    schedule: { enabled: false, cronExpression: '0 9 * * *' },
  });
  expect(Date.parse(listed?.schedule?.nextRunAt ?? '')).toBeGreaterThan(Date.now());
  expect(() =>
    sources.enqueueSync({
      sourceIds: [parseId(sourceId, 'JobSource')],
      idempotencyToken: 'disabled-channel-token',
    }),
  ).toThrow('Source is disabled');
});
it('persists individual schedules across reconciliation and restart, then replaces them on global changes', async () => {
  const db = await readyHost();
  let services = db.open().services;
  const override = (cronExpression: string): unknown =>
    services.webSources.mutate({
      kind: 'schedule',
      sourceId,
      cronExpression,
      timezone: 'Asia/Shanghai',
      enabled: true,
    });
  const read = (): string | undefined =>
    services.settings.sourceScheduleOverrides()[channelId]?.cronExpression;
  override('15 8 * * 1,3');
  services.sourceSchedules.reconcile();
  services = db.open().services;
  expect(read()).toBe('15 8 * * 1,3');
  // 每日模式忽略星期，不影响渠道的单独计划。
  services.settings.update({ ...defaults, sourceAutomationWeekday: 0 });
  expect(() => override('bad')).toThrow();
  expect(read()).toBe('15 8 * * 1,3');
  services.settings.update({ ...defaults, sourceAutomationTime: '10:20' });
  expect(services.settings.sourceScheduleOverrides()).toEqual({});
  expect(
    services.webSources.list().find((source) => source.id === sourceId)?.schedule?.cronExpression,
  ).toBe('20 10 * * *');
});
it('快手实习合并渠道计划，分别保存采集参数，按周重置计划', async () => {
  const db = await readyHost();
  const services = db.open().services;
  const kuaishou = services.webSources
    .listChannels()
    .find((item) => item.sources.some((source) => source.id === primary));
  if (!kuaishou) throw new Error('快手实习渠道缺失');
  const web = services.webSources;
  const changes = {
    companyId: kuaishou.companyId,
    channels: {
      [kuaishou.id]: {
        schedule: { cronExpression: '0 8 * * *', timezone: 'Asia/Shanghai', enabled: true },
      },
    },
    collection: {
      [primary]: { requestIntervalMs: 7250, pageSize: 42 },
      [campus]: { requestIntervalMs: 0, pageSize: 19 },
    },
  };
  for (const collection of [
    { [sourceId]: { requestIntervalMs: 10 } },
    { [primary]: { pageSize: 101 } },
  ])
    expect(() => {
      web.saveSettings({ ...changes, collection });
    }).toThrow();
  const fixed = web.list().find((s) => s.slug === 'didi-intern');
  if (!fixed) throw new Error('缺少固定页长的滴滴来源');
  expect(() => {
    web.saveSettings({
      companyId: fixed.companyId,
      channels: {},
      collection: { [fixed.id]: { pageSize: 1 } },
    });
  }).toThrow('每页职位数');
  expect(services.settings.sourceScheduleOverrides()).toEqual({});
  web.saveSettings(changes);
  expect(web.settingsFor([kuaishou]).collection).toEqual(changes.collection);
  const sync = new SqliteSyncRepository(db.client);
  const readSource = (id: string): ReturnType<SqliteSyncRepository['getSource']> =>
    sync.getSource(parseId(id, 'JobSource'));
  const snapshot = readSource(primary);
  expect(snapshot).toMatchObject({ requestIntervalMs: 7250, config: { pageSize: 42 } });
  expect(readSource(campus)).toMatchObject({
    requestIntervalMs: 0,
    config: { pageSize: 19 },
  });
  web.saveSettings({ ...changes, channels: {}, collection: { [primary]: {} } });
  expect(readSource(primary)?.config).toMatchObject({ pageSize: 100 });
  expect(readSource(primary)?.requestIntervalMs).toBeUndefined();
  expect(snapshot?.config).toMatchObject({ pageSize: 42 });
  expect(readSource(campus)?.requestIntervalMs).toBe(0);
  const cron = (id: string): unknown =>
    db.client
      .prepare(`SELECT cron_expression FROM ${periodicConfigProjection} WHERE schedule_key=?`)
      .pluck()
      .get('source.sync:' + id);
  expect(cron(primary)).toBe('0 8 * * *');
  expect(cron(campus)).toBe('0 8 * * *');
  services.webSources.mutate({ kind: 'schedule-reset', sourceId: campus });
  expect(cron(primary)).toBe('0 3 * * *');
  expect(readSource(campus)?.config).toMatchObject({ pageSize: 19 });
  // 按周同步后只改星期也应重置独立计划，周日的 0 不能回退成周一。
  const weekly = { ...defaults, sourceAutomationFrequency: 'weekly' } as const;
  for (const sourceAutomationWeekday of [-1, 1.5, 7]) {
    const input = { ...weekly, sourceAutomationWeekday };
    expect(webSettingsMutationSchema.safeParse(input).success).toBe(false);
  }
  services.settings.update({ ...weekly, sourceAutomationWeekday: 6 });
  expect(cron(primary)).toBe('0 3 * * 6');
  web.saveSettings({ ...changes, collection: {} });
  expect(cron(primary)).toBe('0 8 * * *');
  const sunday = webSettingsMutationSchema.parse({ ...weekly, sourceAutomationWeekday: 0 });
  services.settings.update(sunday);
  const saved = webSettingsSchema.parse(services.settings.get());
  expect(saved.sourceAutomation.weekday).toBe(0);
  expect(services.settings.sourceScheduleOverrides()).toEqual({});
  expect(cron(primary)).toBe('0 3 * * 0');
  expect(cron(campus)).toBe('0 3 * * 0');
});
