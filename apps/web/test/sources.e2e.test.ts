import { scanTaskProjection } from '@jobhunter/recruitment/persistence/scan-task-sql';
import { periodicConfigProjection } from '@jobhunter/common/persistence/periodic-config';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import { resolveAppConfig, resolveBootstrapConfig } from '@jobhunter/common/config/index';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { parseId, SystemIdGenerator, utcInstant } from '@jobhunter/common/domain';
import { HandlerRegistry, ScheduleService } from '@jobhunter/common/tasks';
import { SqliteSettingsStore } from '@jobhunter/recruitment/persistence/settings';
import { webSettingsMutationSchema, webSettingsSchema } from '@jobhunter/recruitment/contracts/web';
import { SqliteSyncRepository } from '@jobhunter/recruitment/persistence/sync-repository';
import { createSourceSyncTaskHandler } from '@jobhunter/recruitment/sync/job-sync-handler';
import {
  firstPartySourceCatalog,
  firstPartyIndustryPackages,
  type IndustrySourcePackage,
} from '@jobhunter/recruitment/catalog-data';
import { describe, expect, it } from 'vitest';
import { createLocalWebContainer } from '../src/server/container.js';

const companyId = '018f0000-0000-7000-8f00-00000000f901';
const channelId = '018f0000-0000-7000-8f00-00000000f902';
const sourceId = '018f0000-0000-7000-8f00-00000000f903';

/** 该套测试的额外来源通过宿主清单声明，不依赖未装配的数据库孤立来源。 */
const sourcePackages: readonly IndustrySourcePackage[] = [
  ...firstPartyIndustryPackages,
  {
    key: 'web-fixture',
    version: '0.1.0',
    industry: '测试',
    companies: [
      {
        key: 'fixture-tencent',
        catalog: [
          {
            company: {
              id: companyId,
              slug: 'fixture-tencent',
              name: '腾讯',
              aliases: [],
              industry: null,
              sizeTag: 'other',
            },
            channel: {
              id: channelId,
              slug: 'fixture-tencent-intern',
              type: 'intern',
              enabledByDefault: true,
              supportNote: null,
            },
            sources: [
              {
                id: sourceId,
                slug: 'fixture-tencent-intern',
                adapterKey: 'fixture.tencent.intern',
                coverageRole: 'required',
                recruitmentType: 'campus',
                baseUrl: 'https://careers.tencent.com',
                config: {},
                enabledByDefault: true,
                supportStatus: 'supported',
                supportNote: null,
                defaultRateLimit: { requestsPerMinute: 12, burst: 1 },
              },
            ],
          },
        ],
      },
    ],
  },
];

/** 目录增长不改变启动幂等契约；数量按逻辑渠道与物理来源各自核对。 */
const catalogCounts = {
  companies: new Set(firstPartySourceCatalog.map((entry) => entry.company.id)).size,
  channels: firstPartySourceCatalog.length,
  sources: firstPartySourceCatalog.flatMap((entry) => entry.sources).length,
};

/** 构造测试输入或执行断言的辅助逻辑。 */
function seedSource(dataRoot: string): void {
  const database = openSqliteDatabase({ dataRoot });
  try {
    database.client
      .prepare(
        `INSERT INTO companies
         (id, slug, name, aliases_json, enabled, created_at, updated_at)
         VALUES (?, 'fixture-tencent', '腾讯', '[]', 1, 1, 1)`,
      )
      .run(companyId);
    database.client
      .prepare(
        `INSERT INTO source_channels
         (id, company_id, channel, slug, enabled, created_at, updated_at)
         VALUES (?, ?, 'intern', 'fixture-tencent-intern', 1, 1, 1)`,
      )
      .run(channelId, companyId);
    database.client
      .prepare(
        `INSERT INTO job_sources
         (id, company_id, channel_id, slug, adapter_key, coverage_role, base_url, config_json,
          sync_policy_version, sync_policy_json, enabled, support_status, health_status,
          consecutive_failures, last_success_at, created_at, updated_at)
         VALUES (?, ?, ?, 'fixture-tencent-intern', 'fixture.tencent.intern', 'required',
          'https://careers.tencent.com', '{}', 'v1', '{}', 1, 'supported', 'healthy',
          0, 2, 1, 2)`,
      )
      .run(sourceId, companyId, channelId);
    database.client
      .prepare(
        `WITH scan_input (id, source_id, trigger, status, coverage, stats_json, started_at, finished_at) AS (VALUES ('018f0000-0000-7000-8000-000000000301', ?, 'manual', 'succeeded', 'complete', '{"created":3,"updated":1}', 1, 2))
INSERT INTO tasks(id,task_type,private_state,public_state,status,idempotency_key,attempt_count,available_at,created_at,started_at,finished_at)
 SELECT id,'source.sync',json_object('sourceId',source_id,'trigger',trigger),json_object('scans',json_object(source_id,json_object('status',status,'coverage',coverage,'stats',json(stats_json)))),CASE WHEN status='partial' THEN 'succeeded' ELSE status END,'fixture:'||id,1,started_at,started_at,started_at,finished_at FROM scan_input`,
      )
      .run(sourceId);
    const profile = JSON.stringify({
      basicInfo: { name: null, phone: null, email: null, location: null, website: null },
      targetRoles: ['大模型应用开发'],
      preferences: {
        locations: [],
        companySizes: [],
        employmentTypes: [],
        excludedTerms: [],
        remoteAccepted: null,
      },
      education: [],
      workExperience: [],
      projects: [],
      works: [],
      competitions: [],
      certificates: [],
      languages: [],
      skills: [],
      domains: [],
      yearsOfExperience: null,
      managementExperience: null,
    });
    database.client
      .prepare(
        `INSERT INTO candidate_profiles (id, name, created_at, updated_at)
         VALUES ('018f0000-0000-7000-8000-000000000401', '测试画像', 1, 1)`,
      )
      .run();
    database.client
      .prepare(
        `WITH profile_input (id, profile_id, version_no, profile_json, content_hash, is_current, created_at) AS (VALUES ('018f0000-0000-7000-8000-000000000402', '018f0000-0000-7000-8000-000000000401', 1, ?, ?, 1, 1))
INSERT INTO profile_versions (id,profile_id,version_no,content_hash,is_current,created_at,matching_constraints_json,basic_info_json,target_roles_json,intended_roles_json,preferences_json,education_json,work_experience_json,projects_json,works_json,competitions_json,certificates_json,languages_json,professional_skills,self_evaluation,skills_json,domains_json,years_of_experience,management_experience)
SELECT id,profile_id,version_no,content_hash,is_current,created_at,COALESCE(json_extract(profile_json,'$.matchingConstraints'),'{}'),COALESCE(json_extract(profile_json,'$.basicInfo'),'{}'),COALESCE(json_extract(profile_json,'$.targetRoles'),'[]'),COALESCE(json_extract(profile_json,'$.intendedRoles'),'[]'),COALESCE(json_extract(profile_json,'$.preferences'),'{}'),COALESCE(json_extract(profile_json,'$.education'),'[]'),COALESCE(json_extract(profile_json,'$.workExperience'),'[]'),COALESCE(json_extract(profile_json,'$.projects'),'[]'),COALESCE(json_extract(profile_json,'$.works'),'[]'),COALESCE(json_extract(profile_json,'$.competitions'),'[]'),COALESCE(json_extract(profile_json,'$.certificates'),'[]'),COALESCE(json_extract(profile_json,'$.languages'),'[]'),json_extract(profile_json,'$.professionalSkills'),json_extract(profile_json,'$.selfEvaluation'),COALESCE(json_extract(profile_json,'$.skills'),'[]'),COALESCE(json_extract(profile_json,'$.domains'),'[]'),json_extract(profile_json,'$.yearsOfExperience'),json_extract(profile_json,'$.managementExperience') FROM profile_input`,
      )
      .run(profile, 'a'.repeat(64));
  } finally {
    database.close();
  }
}

it('does not enqueue due new-energy schedules while the plugin is disabled', async () => {
  const root = await createTemporaryDataRoot('jh-disabled-industry-schedule-');
  try {
    seedSource(root.path);
    const bootstrap = resolveBootstrapConfig({
      cli: { dataRoot: root.path },
      environment: {},
      cwd: root.path,
    });
    const web = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }), {
      sourcePackages,
    });
    const worker = openSqliteDatabase({ dataRoot: root.path });
    try {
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
        expect(
          client
            .prepare(
              `SELECT COUNT(*) AS count FROM tasks WHERE task_type='source.sync'
               AND json_extract(private_state, '$.sourceId')=?`,
            )
            .get(energy.id),
        ).toEqual({ count: 0 });
        now = utcInstant(now + day);
      }
    } finally {
      worker.close();
      web.close();
    }
  } finally {
    await root.cleanup();
  }
});

describe('Web source management', () => {
  it('requires a confirmed target role before queueing source sync', async () => {
    const root = await createTemporaryDataRoot('jobhunter-web-source-readiness-');
    try {
      seedSource(root.path);
      const database = openSqliteDatabase({ dataRoot: root.path });
      try {
        database.client.prepare('DELETE FROM profile_versions').run();
        database.client.prepare('DELETE FROM candidate_profiles').run();
      } finally {
        database.close();
      }
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const container = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }), {
        sourcePackages,
      });
      try {
        expect(container.services.sources.isSyncReady()).toBe(false);
        expect(() =>
          container.services.webSources.mutate({
            kind: 'sync',
            sourceId,
            idempotencyToken: 'blocked-request',
          }),
        ).toThrow('请先在个人资料中确认目标岗位');
        expect(container.services.tasks.list().filter((task) => task.status === 'pending')).toEqual(
          [],
        );
      } finally {
        container.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  it('同渠道两个入口只发布一个同步任务', async () => {
    const root = await createTemporaryDataRoot('jobhunter-web-channel-fanout-');
    try {
      seedSource(root.path);
      const secondSourceId = '018f0000-0000-7000-8f00-00000000f904';
      const firstSource = sourcePackages
        .flatMap((pack) => pack.companies)
        .flatMap((plugin) => plugin.catalog)
        .flatMap((entry) => entry.sources)
        .find((source) => source.id === sourceId);
      if (!firstSource) throw new Error('Missing fixture source');
      const fanoutPackages = sourcePackages.map((pack) => ({
        ...pack,
        companies: pack.companies.map((plugin) => ({
          ...plugin,
          catalog: plugin.catalog.map((entry) =>
            entry.channel.id === channelId
              ? {
                  ...entry,
                  sources: [
                    ...entry.sources,
                    {
                      ...firstSource,
                      id: secondSourceId,
                      slug: 'fixture-tencent-intern-second',
                      adapterKey: 'fixture.tencent.intern.second',
                      baseUrl: 'https://careers.tencent.com/second',
                    },
                  ],
                }
              : entry,
          ),
        })),
      }));
      const database = openSqliteDatabase({ dataRoot: root.path });
      try {
        database.client
          .prepare(
            `INSERT INTO job_sources
             (id, company_id, channel_id, slug, adapter_key, coverage_role,
              base_url, config_json, sync_policy_version, sync_policy_json, enabled,
              support_status, health_status, created_at, updated_at)
             VALUES (?, ?, ?, 'fixture-tencent-intern-second', 'fixture.tencent.intern.second', 'required',
                     'https://careers.tencent.com/second', '{}', 'v1', '{}', 1,
                     'supported', 'unknown', 1, 1)`,
          )
          .run(secondSourceId, companyId, channelId);
      } finally {
        database.close();
      }
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const container = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }), {
        sourcePackages: fanoutPackages,
      });
      try {
        const result = container.services.webSources.mutateChannel({
          kind: 'sync',
          channelId,
          idempotencyToken: 'fanout-request-token',
        });
        expect(result).toMatchObject({ kind: 'tasks', tasks: [{}] });
        const syncs = container.services.tasks
          .list()
          .filter((task) => task.taskType === 'source.sync' && task.status === 'pending');
        expect(syncs.map((task) => task.payload)).toEqual([
          {
            sourceIds: expect.arrayContaining([sourceId, secondSourceId]) as unknown,
            trigger: 'manual',
          },
        ]);
        // 在任一入口更改计划都应作用于整个逻辑渠道。
        const schedule = (id: string, cronExpression: string): void => {
          container.services.webSources.mutate({
            kind: 'schedule',
            sourceId: id,
            cronExpression,
            timezone: 'Asia/Shanghai',
            enabled: true,
          });
        };
        schedule(sourceId, '0 9 * * *');
        schedule(secondSourceId, '0 8 * * *');
        const plans = (): unknown[] => {
          const handle = openSqliteDatabase({ dataRoot: root.path });
          try {
            return handle.client
              .prepare(
                `SELECT payload_json FROM ${periodicConfigProjection}
            WHERE enabled=1 AND id IN (?,?)`,
              )
              .pluck()
              .all(sourceId, secondSourceId)
              .map((value) => JSON.parse(String(value)) as unknown);
          } finally {
            handle.close();
          }
        };
        expect(plans()).toEqual([
          {
            trigger: 'schedule',
            sourceIds: expect.arrayContaining([sourceId, secondSourceId]) as unknown,
          },
        ]);
        expect(
          container.services.webSources
            .list()
            .filter(
              (s) =>
                s.channelId === channelId &&
                s.schedule?.enabled &&
                s.schedule.cronExpression === '0 8 * * *',
            ),
        ).toHaveLength(2);
        // 共享计划的首个来源退出后，剩余来源立即接管；恢复后重新合并。
        expect(
          container.services.webSources.mutate({ kind: 'enable', sourceId, enabled: false }),
        ).toMatchObject({ source: { enabled: false, schedule: { enabled: false } } });
        expect(plans()).toEqual([{ sourceId: secondSourceId, trigger: 'schedule' }]);
        expect(
          container.services.webSources.mutate({ kind: 'enable', sourceId, enabled: true }),
        ).toMatchObject({ source: { enabled: true, schedule: { enabled: true } } });
        expect(plans()).toEqual([{ sourceIds: [sourceId, secondSourceId], trigger: 'schedule' }]);
        schedule(secondSourceId, '0 10 * * *');
        expect(plans()).toEqual([{ sourceIds: [sourceId, secondSourceId], trigger: 'schedule' }]);
        expect(
          container.services.settings.sourceScheduleOverrides()[channelId]?.cronExpression,
        ).toBe('0 10 * * *');
      } finally {
        container.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  it('手动停用跨设置保存、招聘类型切换和重启生效，计划写入失败时一起回滚', async () => {
    const root = await createTemporaryDataRoot('jobhunter-manual-channel-');
    try {
      seedSource(root.path);
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const config = resolveAppConfig({ bootstrap, environment: {} });
      let container = createLocalWebContainer(config, { sourcePackages });
      const database = openSqliteDatabase({ dataRoot: root.path });
      try {
        const toggle = (enabled: boolean): unknown =>
          container.services.webSources.mutateChannel({ kind: 'enable', channelId, enabled });
        const channel = (): unknown =>
          container.services.webSources.listChannels().find((item) => item.id === channelId);
        const active = {
          enabled: true,
          sources: [{ enabled: true, effectiveEnabled: true, schedule: { enabled: true } }],
        };
        const disabled = {
          enabled: false,
          sources: [{ enabled: true, effectiveEnabled: false, schedule: { enabled: false } }],
        };
        const update = {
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
        // 1、在最后的计划写入阶段注入失败，确保开关、手动偏好和全局设置均未提交。
        expect(channel()).toMatchObject(active);
        database.client.exec(`CREATE TRIGGER reject_plan BEFORE UPDATE ON application_settings
          WHEN NEW.key='task.periodic:source.sync:${sourceId}'
          BEGIN SELECT RAISE(ABORT, 'schedule failure'); END;`);
        expect(() => toggle(false)).toThrow('schedule failure');
        expect(() => {
          container.services.webSources.saveSettings({
            companyId,
            channels: { [channelId]: { enabled: false } },
            collection: { [sourceId]: { requestIntervalMs: 6250 } },
          });
        }).toThrow('schedule failure');
        expect(
          new SqliteSettingsStore(database.client).get('sources.collectionOverrides'),
        ).toBeNull();
        expect(() =>
          container.services.webSources.mutate({ kind: 'enable', sourceId, enabled: false }),
        ).toThrow('schedule failure');
        expect(() =>
          container.services.settings.update({ ...update, sourceAutomationTime: '06:00' }),
        ).toThrow('schedule failure');
        expect(channel()).toMatchObject(active);
        expect(container.services.settings.get().sourceAutomation.time).toBe('03:00');
        expect(new SqliteSettingsStore(database.client).get('sources.disabledChannels')).toEqual(
          [],
        );
        database.client.exec('DROP TRIGGER reject_plan');

        // 2、单个渠道停用后，其他实习渠道和切换后的校招正常工作。
        expect(toggle(false)).toMatchObject({ channel: disabled });
        container.services.settings.update(update);
        expect(channel()).toMatchObject(disabled);
        expect(container.services.webSources.listSyncableChannelIds()).not.toContain(channelId);
        expect(container.services.webSources.listSyncableChannelIds().length).toBeGreaterThan(0);
        container.services.settings.update({ ...update, sourceSyncChannel: 'campus' });
        expect(() => toggle(true)).toThrow('请先在设置中切换同步招聘渠道');
        expect(container.services.webSources.listSyncableChannelIds().length).toBeGreaterThan(0);
        container.services.settings.update(update);
        expect(channel()).toMatchObject(disabled);
        container.close();
        container = createLocalWebContainer(config, { sourcePackages });
        expect(channel()).toMatchObject(disabled);
        expect(toggle(true)).toMatchObject({ channel: active });
        expect(container.services.webSources.listSyncableChannelIds()).toContain(channelId);
      } finally {
        database.close();
        container.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  it('defaults to internship sync and cancels pending work when the active channel changes', async () => {
    const root = await createTemporaryDataRoot('jobhunter-web-settings-');
    try {
      seedSource(root.path);
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const container = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }), {
        sourcePackages,
      });
      try {
        expect(container.services.settings.get()).toEqual({
          analysisModelAvailable: false,
          sourceSync: { channel: 'intern', categoryFilterEnabled: false },
          sourceAutomation: { enabled: true, frequency: 'daily', time: '03:00', weekday: 1 },
          matchingAutomation: { rulesEnabled: true, modelEnabled: false, adviceEnabled: false },
          jobListPreferences: { defaultSort: 'published_desc', rememberFilters: false },
          aiConversations: { streamOutput: true },
        });
        container.services.sources.enqueueSync({
          sourceIds: [parseId(sourceId, 'JobSource')],
          idempotencyToken: 'cancel-after-channel-change',
        });
        container.services.webSources.mutate({
          kind: 'schedule',
          sourceId,
          cronExpression: '0 9 * * *',
          timezone: 'Asia/Shanghai',
          enabled: true,
        });
        const update = {
          sourceSyncChannel: 'campus',
          sourceCategoryFilterEnabled: true,
          sourceAutomationEnabled: false,
          sourceAutomationFrequency: 'weekly',
          sourceAutomationTime: '09:30',
          automaticRuleScoringEnabled: false,
          automaticModelScoringEnabled: false,
          automaticAdviceEnabled: false,
          defaultJobSort: 'published_desc',
          rememberJobFilters: true,
          aiStreamOutputEnabled: false,
        } as const;
        expect(() =>
          container.services.settings.update({ ...update, automaticModelScoringEnabled: true }),
        ).toThrow('请先配置职位分析模型。');
        expect(() =>
          container.services.settings.update({ ...update, automaticAdviceEnabled: true }),
        ).toThrow('请先配置职位分析模型。');
        expect(container.services.settings.get().sourceSync.channel).toBe('intern');
        expect(container.services.settings.update(update)).toEqual({
          analysisModelAvailable: false,
          sourceSync: { channel: 'campus', categoryFilterEnabled: true },
          sourceAutomation: { enabled: false, frequency: 'weekly', time: '09:30', weekday: 1 },
          matchingAutomation: { rulesEnabled: false, modelEnabled: false, adviceEnabled: false },
          jobListPreferences: { defaultSort: 'published_desc', rememberFilters: true },
          aiConversations: { streamOutput: false },
        });
        container.services.sourceSchedules.reconcile();
        expect(
          container.services.tasks.list().find((task) => task.status === 'cancelled')?.status,
        ).toBe('cancelled');
        expect(
          container.services.webSources.list().find((source) => source.id === sourceId)?.schedule,
        ).toMatchObject({ enabled: false, cronExpression: '30 9 * * 1' });
        expect(() =>
          container.services.webSources.mutate({
            kind: 'sync',
            sourceId,
            idempotencyToken: 'inactive-intern-source',
          }),
        ).toThrow('当前选择的同步招聘渠道');
        const activeChannelTasks = container.services.sources.enqueueChannelSync({
          channelIds: 'all',
          idempotencyToken: 'all-active-campus-channels',
        });
        expect(activeChannelTasks.length).toBeGreaterThan(0);
        const channelBySource = new Map(
          container.services.sources.list().map((source) => [source.id, source.channel]),
        );
        const groups = activeChannelTasks.map(({ task }) => {
          const target = task.payload as { sourceId: string; sourceIds?: string[] };
          return target.sourceIds ?? [target.sourceId];
        });
        expect(
          groups.flat().every((id) => channelBySource.get(parseId(id, 'JobSource')) === 'campus'),
        ).toBe(true);
        const expected = container.services.sources
          .listChannels()
          .filter((c) => c.channel === 'campus' && c.effectiveEnabled)
          .map((c) =>
            c.sources
              .filter((s) => s.effectiveEnabled)
              .map((s) => s.id)
              .sort(),
          )
          .filter((group) => group.length);
        expect(groups.map((group) => group.slice().sort())).toEqual(
          expect.arrayContaining(expected),
        );
        expect(groups).toHaveLength(expected.length);
        expect(
          container.services.webSources
            .listChannels()
            .filter((channel) => channel.enabled)
            .map((channel) => channel.channel),
        ).toEqual(expect.arrayContaining(['campus']));
        expect(
          container.services.webSources
            .listChannels()
            .filter((channel) => channel.enabled)
            .some((channel) => channel.channel !== 'campus'),
        ).toBe(false);
      } finally {
        container.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  it('reconciles the complete first-party catalog idempotently on startup', async () => {
    const root = await createTemporaryDataRoot('jobhunter-web-source-catalog-');
    try {
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const config = resolveAppConfig({ bootstrap, environment: {} });
      createLocalWebContainer(config).close();

      const initial = openSqliteDatabase({ dataRoot: root.path });
      try {
        expect(
          initial.client.prepare(`SELECT count(*) FROM ${periodicConfigProjection}`).pluck().get(),
        ).toBe(catalogCounts.sources);
        expect(
          initial.client
            .prepare(
              `SELECT count(*) FROM ${periodicConfigProjection} WHERE task_type = 'source.sync' AND enabled = 1`,
            )
            .pluck()
            .get(),
        ).toBe(0);
      } finally {
        initial.close();
      }

      const customized = openSqliteDatabase({ dataRoot: root.path });
      try {
        customized.client
          .prepare(
            `UPDATE job_sources
             SET config_json = '{"custom":true}', enabled = 0, health_status = 'unhealthy'
             WHERE id = '018f0000-0000-7000-8000-000000000211'`,
          )
          .run();
        customized.client
          .prepare(
            `WITH scan_input (id, source_id, trigger, status, coverage, stats_json, started_at, finished_at) AS (VALUES ('018f0000-0000-7000-8f00-00000000f911', '018f0000-0000-7000-8000-000000000211', 'manual', 'succeeded', 'complete', '{}', 1, 2))
INSERT INTO tasks(id,task_type,private_state,public_state,status,idempotency_key,attempt_count,available_at,created_at,started_at,finished_at)
 SELECT id,'source.sync',json_object('sourceId',source_id,'trigger',trigger),json_object('scans',json_object(source_id,json_object('status',status,'coverage',coverage,'stats',json(stats_json)))),CASE WHEN status='partial' THEN 'succeeded' ELSE status END,'fixture:'||id,1,started_at,started_at,started_at,finished_at FROM scan_input`,
          )
          .run();
      } finally {
        customized.close();
      }
      createLocalWebContainer(config).close();

      const database = openSqliteDatabase({ dataRoot: root.path });
      try {
        expect(database.client.prepare('SELECT count(*) FROM companies').pluck().get()).toBe(
          catalogCounts.companies,
        );
        expect(database.client.prepare('SELECT count(*) FROM source_channels').pluck().get()).toBe(
          catalogCounts.channels,
        );
        expect(database.client.prepare('SELECT count(*) FROM job_sources').pluck().get()).toBe(
          catalogCounts.sources,
        );
        expect(
          database.client.prepare(`SELECT count(*) FROM ${periodicConfigProjection}`).pluck().get(),
        ).toBe(catalogCounts.sources);
        expect(
          database.client
            .prepare('SELECT DISTINCT channel FROM source_channels WHERE enabled = 1')
            .pluck()
            .all(),
        ).toEqual(['intern']);
        expect(
          database.client
            .prepare(
              `SELECT config_json, enabled, health_status
               FROM job_sources WHERE id = '018f0000-0000-7000-8000-000000000211'`,
            )
            .get(),
        ).toEqual({ config_json: '{"custom":true}', enabled: 0, health_status: 'unhealthy' });
        expect(
          database.client
            .prepare(
              `SELECT count(*) FROM ${scanTaskProjection}
               WHERE source_id = '018f0000-0000-7000-8000-000000000211'`,
            )
            .pluck()
            .get(),
        ).toBe(1);
      } finally {
        database.close();
      }
    } finally {
      await root.cleanup();
    }
  });

  it('projects source state and persists idempotent actions and schedules', async () => {
    const root = await createTemporaryDataRoot('jobhunter-web-sources-');
    try {
      seedSource(root.path);
      const bootstrap = resolveBootstrapConfig({
        cli: { dataRoot: root.path },
        environment: {},
        cwd: root.path,
      });
      const container = createLocalWebContainer(resolveAppConfig({ bootstrap, environment: {} }), {
        sourcePackages,
      });
      try {
        const schedules = openSqliteDatabase({ dataRoot: root.path });
        try {
          expect(
            schedules.client
              .prepare(`SELECT count(*) FROM ${periodicConfigProjection}`)
              .pluck()
              .get(),
          ).toBe(catalogCounts.sources + 1);
          // 按实际入选的实习来源核对；一个聚合计划可以包含两个物理来源。
          const enabledPackages = sourcePackages.filter((pack) => pack.enabledByDefault !== false);
          const expectedIds = enabledPackages.flatMap((pack) =>
            pack.companies.flatMap((member) =>
              member.catalog
                .filter(
                  (entry) =>
                    entry.channel.type === 'intern' &&
                    entry.sources.some((source) => source.supportStatus === 'supported'),
                )
                .flatMap((entry) =>
                  entry.sources
                    .filter((source) => source.enabledByDefault)
                    .map((source) => source.id),
                ),
            ),
          );
          const scheduledIds = schedules.client
            .prepare(
              `SELECT member.value FROM ${periodicConfigProjection} s,
            json_each(COALESCE(s.payload_json -> '$.sourceIds', json_array(json_extract(s.payload_json,'$.sourceId')))) member
            WHERE s.task_type='source.sync' AND s.enabled=1 ORDER BY member.value`,
            )
            .pluck()
            .all();
          expect(scheduledIds).toEqual([...new Set(expectedIds)].sort());
          // 扩展开关和计划一起提交，重新启用恢复原渠道选择。
          const scheduleEnabled = (): unknown =>
            schedules.client
              .prepare(`SELECT enabled FROM ${periodicConfigProjection} WHERE schedule_key=?`)
              .pluck()
              .get(`source.sync:${sourceId}`);
          container.services.extensions.set('industry.web-fixture', false);
          expect(scheduleEnabled()).toBe(0);
          expect(() =>
            container.services.sources.enqueueSync({ sourceIds: [parseId(sourceId, 'JobSource')] }),
          ).toThrow(/disabled/);
          expect(
            container.services.webSources.list().find((source) => source.id === sourceId),
          ).toMatchObject({ enabled: true, effectiveEnabled: false });
          container.services.extensions.set('industry.web-fixture', true);
          expect(scheduleEnabled()).toBe(1);
        } finally {
          schedules.close();
        }
        expect(
          container.services.webSources.list().find((source) => source.id === sourceId),
        ).toMatchObject({
          id: sourceId,
          companyName: '腾讯',
          enabled: true,
          healthStatus: 'healthy',
          lastSuccessAt: new Date(2).toISOString(),
          latestRun: {
            status: 'succeeded',
            coverage: 'complete',
            stats: { created: 3, updated: 1 },
          },
          schedule: {
            cronExpression: '0 3 * * *',
            timezone: 'Asia/Shanghai',
            enabled: true,
          },
        });
        expect(
          container.services.webSources.listChannels().find((channel) => channel.id === channelId),
        ).toMatchObject({
          id: channelId,
          channel: 'intern',
          supportStatus: 'supported',
          healthStatus: 'healthy',
          sources: [{ id: sourceId, effectiveEnabled: true }],
        });

        const syncInput = {
          kind: 'sync' as const,
          sourceId,
          idempotencyToken: 'same-request-token',
        };
        const firstSync = container.services.webSources.mutate(syncInput);
        const secondSync = container.services.webSources.mutate(syncInput);
        expect(firstSync).toMatchObject({ kind: 'task', task: { deduplicated: false } });
        expect(secondSync).toMatchObject({
          kind: 'task',
          task: {
            taskId: firstSync.kind === 'task' ? firstSync.task.taskId : '',
            deduplicated: true,
          },
        });
        const channelSync = container.services.webSources.mutateChannel({
          kind: 'sync',
          channelId,
          idempotencyToken: 'channel-request-token',
        });
        expect(channelSync).toMatchObject({
          kind: 'tasks',
          tasks: [{ deduplicated: true }],
        });

        const health = container.services.webSources.mutate({
          kind: 'health',
          sourceId,
          idempotencyToken: 'health-request-token',
        });
        expect(health).toMatchObject({ kind: 'task', task: { deduplicated: false } });
        expect(
          container.services.tasks
            .list()
            .filter((task) => task.status === 'pending')
            .map((task) => task.taskType)
            .sort(),
        ).toEqual(['source.health-check', 'source.sync']);

        const disabled = container.services.webSources.mutate({
          kind: 'enable',
          sourceId,
          enabled: false,
        });
        expect(disabled).toMatchObject({ kind: 'source', source: { enabled: false } });
        // 只有一个物理入口，停用后渠道总开关保留，Web 和 CLI 均不能再将其标记为有效。
        for (const service of [container.services.webSources, container.services.sources]) {
          expect(service.listChannels().find((channel) => channel.id === channelId)).toMatchObject({
            enabled: true,
            effectiveEnabled: false,
          });
        }
        expect(container.services.webSources.listSyncableChannelIds()).not.toContain(channelId);

        const scheduled = container.services.webSources.mutate({
          kind: 'schedule',
          sourceId,
          cronExpression: '0 9 * * *',
          timezone: 'Asia/Shanghai',
          enabled: true,
        });
        expect(scheduled).toMatchObject({
          kind: 'source',
          source: {
            schedule: {
              cronExpression: '0 9 * * *',
              timezone: 'Asia/Shanghai',
              enabled: false,
            },
          },
        });
        const listed = container.services.webSources
          .list()
          .find((source) => source.id === sourceId);
        expect(listed?.enabled).toBe(false);
        expect(Date.parse(listed?.schedule?.nextRunAt ?? '')).toBeGreaterThan(Date.now());
        const disabledChannel = container.services.webSources.mutateChannel({
          kind: 'enable',
          channelId,
          enabled: false,
        });
        expect(disabledChannel).toMatchObject({ kind: 'channel', channel: { enabled: false } });
        expect(() =>
          container.services.sources.enqueueSync({
            sourceIds: [parseId(sourceId, 'JobSource')],
            idempotencyToken: 'disabled-channel-token',
          }),
        ).toThrow('Source is disabled');
      } finally {
        container.close();
      }
    } finally {
      await root.cleanup();
    }
  });
});

it('persists individual schedules across reconciliation and restart, then replaces them on global changes', async () => {
  const root = await createTemporaryDataRoot('source-schedule-overrides-');
  try {
    seedSource(root.path);
    const bootstrap = resolveBootstrapConfig({
      cli: { dataRoot: root.path },
      environment: {},
      cwd: root.path,
    });
    const config = resolveAppConfig({ bootstrap, environment: {} });
    let container = createLocalWebContainer(config, { sourcePackages });
    try {
      container.services.webSources.mutate({
        kind: 'schedule',
        sourceId,
        cronExpression: '15 8 * * 1,3',
        timezone: 'Asia/Shanghai',
        enabled: true,
      });
      container.services.sourceSchedules.reconcile();
      expect(
        container.services.webSources.list().find((source) => source.id === sourceId)?.schedule,
      ).toMatchObject({ cronExpression: '15 8 * * 1,3', enabled: true });
      container.close();
      container = createLocalWebContainer(config, { sourcePackages });
      expect(
        container.services.webSources.list().find((source) => source.id === sourceId)?.schedule
          ?.cronExpression,
      ).toBe('15 8 * * 1,3');
      const current = container.services.settings.get();
      const mutation = {
        sourceSyncChannel: current.sourceSync.channel,
        sourceCategoryFilterEnabled: current.sourceSync.categoryFilterEnabled,
        sourceAutomationEnabled: current.sourceAutomation.enabled,
        sourceAutomationFrequency: current.sourceAutomation.frequency,
        sourceAutomationTime: current.sourceAutomation.time,
        automaticRuleScoringEnabled: current.matchingAutomation.rulesEnabled,
        automaticModelScoringEnabled: current.matchingAutomation.modelEnabled,
        automaticAdviceEnabled: current.matchingAutomation.adviceEnabled,
        defaultJobSort: current.jobListPreferences.defaultSort,
        rememberJobFilters: !current.jobListPreferences.rememberFilters,
        aiStreamOutputEnabled: current.aiConversations.streamOutput,
      };
      // 每日模式忽略星期，不影响渠道的单独计划。
      container.services.settings.update({ ...mutation, sourceAutomationWeekday: 0 });
      expect(container.services.settings.sourceScheduleOverrides()[channelId]?.cronExpression).toBe(
        '15 8 * * 1,3',
      );
      expect(() =>
        container.services.webSources.mutate({
          kind: 'schedule',
          sourceId,
          cronExpression: 'bad',
          timezone: 'Asia/Shanghai',
          enabled: true,
        }),
      ).toThrow();
      expect(container.services.settings.sourceScheduleOverrides()[channelId]?.cronExpression).toBe(
        '15 8 * * 1,3',
      );
      container.services.settings.update({ ...mutation, sourceAutomationTime: '10:20' });
      expect(container.services.settings.sourceScheduleOverrides()).toEqual({});
      expect(
        container.services.webSources.list().find((source) => source.id === sourceId)?.schedule
          ?.cronExpression,
      ).toBe('20 10 * * *');
      const primary = '018f0000-0000-7000-8000-000000000251';
      const campus = '018f0000-0000-7000-8000-000000000252';
      const kuaishou = container.services.webSources
        .listChannels()
        .find((item) => item.sources.some((source) => source.id === primary));
      if (!kuaishou) throw new Error('快手实习渠道缺失');
      const web = container.services.webSources;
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
      expect(() => {
        web.saveSettings({ ...changes, collection: { [sourceId]: { requestIntervalMs: 10 } } });
      }).toThrow('来源不可用');
      expect(() => {
        web.saveSettings({ ...changes, collection: { [primary]: { pageSize: 101 } } });
      }).toThrow('每页职位数');
      expect(() => {
        web.saveSettings({ companyId, channels: {}, collection: { [sourceId]: { pageSize: 1 } } });
      }).toThrow('每页职位数');
      expect(container.services.settings.sourceScheduleOverrides()).toEqual({});
      web.saveSettings(changes);
      expect(web.settingsFor([kuaishou]).collection).toEqual(changes.collection);
      container.services.webSources.mutate({
        kind: 'schedule',
        sourceId: campus,
        cronExpression: '0 8 * * *',
        timezone: 'Asia/Shanghai',
        enabled: true,
      });
      const db = openSqliteDatabase({ dataRoot: root.path });
      try {
        const sync = new SqliteSyncRepository(db.client);
        const readSource = (id: string): ReturnType<SqliteSyncRepository['getSource']> =>
          sync.getSource(parseId(id, 'JobSource'));
        const snapshot = readSource(primary);
        expect(snapshot).toMatchObject({ requestIntervalMs: 7250, config: { pageSize: 42 } });
        expect(readSource(campus)).toMatchObject({
          requestIntervalMs: 0,
          config: { pageSize: 19 },
        });
        web.saveSettings({
          companyId: kuaishou.companyId,
          channels: {},
          collection: { [primary]: {} },
        });
        expect(readSource(primary)?.config).toMatchObject({ pageSize: 100 });
        expect(readSource(primary)?.requestIntervalMs).toBeUndefined();
        expect(snapshot?.config).toMatchObject({ pageSize: 42 });
        expect(readSource(campus)?.requestIntervalMs).toBe(0);
        const read = (id: string): { payload_json: string; cron_expression: string } =>
          db.client
            .prepare(
              `SELECT payload_json, cron_expression FROM ${periodicConfigProjection} WHERE schedule_key = ?`,
            )
            .get(`source.sync:${id}`) as { payload_json: string; cron_expression: string };
        expect(JSON.parse(read(primary).payload_json)).toEqual({
          sourceIds: [primary, campus],
          trigger: 'schedule',
        });
        expect(read(primary).cron_expression).toBe('0 8 * * *');
        expect(read(campus).cron_expression).toBe('0 8 * * *');
        container.services.webSources.mutate({ kind: 'schedule-reset', sourceId: campus });
        expect(read(primary).cron_expression).toBe('20 10 * * *');
        expect(readSource(campus)?.config).toMatchObject({ pageSize: 19 });
        expect(JSON.parse(read(primary).payload_json)).toEqual({
          sourceIds: [primary, campus],
          trigger: 'schedule',
        });
        // 旧版若为两个入口分别设置了计划，展示与调度都采用主入口，读取时保留原值。
        const store = new SqliteSettingsStore(db.client);
        const legacy = {
          [campus]: { cronExpression: '0 9 * * *', timezone: 'Asia/Shanghai', enabled: true },
          [primary]: { cronExpression: '0 7 * * *', timezone: 'Asia/Shanghai', enabled: true },
        };
        store.set('sources.scheduleOverrides', legacy, utcInstant(Date.now()));
        container.services.sourceSchedules.reconcile();
        expect(web.settingsFor([kuaishou]).schedules).toEqual({ [kuaishou.id]: legacy[primary] });
        expect(read(primary).cron_expression).toBe('0 7 * * *');
        expect(read(campus).cron_expression).toBe('0 7 * * *');
        expect(store.get('sources.scheduleOverrides')).toEqual(legacy);
        web.saveSettings({
          companyId: kuaishou.companyId,
          channels: { [kuaishou.id]: { schedule: null } },
          collection: {},
        });
        expect(store.get('sources.scheduleOverrides')).toEqual({});
        expect(read(primary).cron_expression).toBe('20 10 * * *');
        expect(read(campus).cron_expression).toBe('20 10 * * *');

        // 按周同步后只改星期也应重置独立计划，周日的 0 不能回退成周一。
        const weekly = { ...mutation, sourceAutomationFrequency: 'weekly' } as const;
        for (const sourceAutomationWeekday of [-1, 1.5, 7]) {
          const input = { ...weekly, sourceAutomationWeekday };
          expect(webSettingsMutationSchema.safeParse(input).success).toBe(false);
        }
        container.services.settings.update({ ...weekly, sourceAutomationWeekday: 6 });
        expect(read(primary).cron_expression).toBe('0 3 * * 6');
        web.saveSettings({ ...changes, collection: {} });
        expect(read(primary).cron_expression).toBe('0 8 * * *');
        const sunday = webSettingsMutationSchema.parse({ ...weekly, sourceAutomationWeekday: 0 });
        container.services.settings.update(sunday);
        const saved = webSettingsSchema.parse(container.services.settings.get());
        expect(saved.sourceAutomation.weekday).toBe(0);
        expect(store.get('sources.scheduleOverrides')).toEqual({});
        expect(read(primary).cron_expression).toBe('0 3 * * 0');
        expect(read(campus).cron_expression).toBe('0 3 * * 0');
      } finally {
        db.close();
      }
    } finally {
      container.close();
    }
  } finally {
    await root.cleanup();
  }
});
