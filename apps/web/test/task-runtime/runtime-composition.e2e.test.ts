import { assertExamples } from '../../../../scripts/test/examples.js';
import { testDatabase } from '../fixtures/database.js';
import { parseId } from '@jobhunter/common/domain';
import { z } from 'zod';
import { expect, it, vi } from 'vitest';
import {
  builtinPlatformPlugins,
  BossCdpSessionProvider,
  ZhilianCdpSessionProvider,
  Job51CdpSessionProvider,
  LiepinCdpSessionProvider,
} from '@jobhunter/recruitment/platform-connectors';
import {
  platformDefinitions,
  platformProviderKeys,
  type PlatformCandidate,
} from '@jobhunter/recruitment/platform-contracts';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import { createProductionTaskApplication } from '../../src/server/task-runtime.js';
import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { resolveAppConfig, resolveBootstrapConfig } from '@jobhunter/common/config/index';
import { HandlerRegistry } from '@jobhunter/common/tasks';
import { createProductionTaskApplication as cliApplication } from '../../../cli/src/task-runtime.js';

/** 真实生产装配和隔离队列验证四平台覆盖值；浏览器及上游不参与。 */
const pacingCases: readonly [
  number,
  Readonly<Partial<Record<'boss' | 'zhilian' | '51job' | 'liepin', number>>>,
][] = [
  [0, { boss: 0, zhilian: 0, '51job': 0, liepin: 1000 }],
  [50, { boss: 100, liepin: 0 }],
];

it('启动新的执行线程时保留宿主中所有平台的连接代次和状态', async () => {
  const db = await testDatabase();
  const host = createProductionTaskApplication({ dataRoot: db.path, periodicEnabled: false });
  try {
    const select = db.client.prepare(
      'SELECT provider_key, generation, status FROM platform_connections ORDER BY provider_key',
    );
    expect(select.all()).toHaveLength(4);
    db.client
      .prepare("UPDATE platform_connections SET generation = generation + 1, status = 'available'")
      .run();
    const active = select.all();
    const thread = createProductionTaskApplication({ dataRoot: db.path, executionOnly: true });
    try {
      expect(select.all()).toEqual(active);
    } finally {
      await thread.close();
    }
    expect(select.all()).toEqual(active);
  } finally {
    await host.close();
  }
});

it('已注册插件经真实任务入口校验，取消连接时释放刚返回的会话', async () => {
  expect(Object.keys(builtinPlatformPlugins).sort()).toEqual([...platformProviderKeys].sort());
  expect(new Set(platformProviderKeys.map((key) => platformDefinitions[key].sourceId)).size).toBe(
    platformProviderKeys.length,
  );

  // 1、在真实注册项上替换连接实现，控制插件交回资源的时刻。
  const ready = Promise.withResolvers<undefined>();
  const release = vi.fn();
  const readNext = vi.fn();
  const connect = vi
    .spyOn(builtinPlatformPlugins.liepin.Provider.prototype, 'connect')
    .mockImplementation(async () => {
      await ready.promise;
      return { disconnect: release, readNext, readDetail: vi.fn() };
    });
  const db = await testDatabase();
  const worker = createProductionTaskApplication({ dataRoot: db.path, periodicEnabled: false });
  try {
    const request = worker.request;
    if (!request) throw new Error('缺少生产任务入口');
    const command = { taskType: 'platform.liepin', idempotencyKey: 'plugin-contract' };
    expect(() =>
      request('enqueue', { ...command, payload: { action: 'connect', targetId: 'page' } }),
    ).toThrow();
    const task = z.object({ taskId: z.uuid() }).parse(
      request('enqueue', {
        ...command,
        payload: { action: 'connect', search: { keyword: '研发' } },
      }),
    );

    // 2、任务取消与连接完成交错时，宿主须释放会话且不能消费职位。
    const running = worker.engine.runOnce(command.taskType);
    try {
      await vi.waitFor(() => {
        expect(connect).toHaveBeenCalledOnce();
      });
      request('cancel', task);
    } finally {
      ready.resolve(undefined);
      await running;
    }
    expect(request('query', task)).toMatchObject({ status: 'cancelled' });
    expect(release).toHaveBeenCalledOnce();
    expect(readNext).not.toHaveBeenCalled();
  } finally {
    ready.resolve(undefined);
    await worker.close();
    connect.mockRestore();
  }
});

assertExamples(pacingCases)('生产统一间隔 %s 与平台覆盖分别传递', async (interval, overrides) => {
  const db = await testDatabase();
  const providers = [
    ['boss', BossCdpSessionProvider],
    ['zhilian', ZhilianCdpSessionProvider],
    ['51job', Job51CdpSessionProvider],
    ['liepin', LiepinCdpSessionProvider],
  ] as const;
  for (const [provider, Provider] of providers)
    vi.spyOn(Provider.prototype, 'connect').mockImplementation(() => {
      let page = 0;
      const candidate = (id: string): PlatformCandidate => ({
        externalJobId: id,
        externalCompanyId: 'company',
        title: '测试岗位',
        company: '测试公司',
        city: '',
        salary: '',
        experience: '',
        education: '',
        sourceUrl: `https://example.test/jobs/${id}`,
      });
      return Promise.resolve({
        readNext: () =>
          Promise.resolve({
            candidates: [candidate(`${provider}-${String(++page)}`)],
            hasMore: true,
          }),
        readDetail: (id) => Promise.resolve({ ...candidate(id), description: '完整岗位正文' }),
        disconnect: () => undefined,
      });
    });
  // 验证装配时传给实际构造器的参数，间隔由共享计时器持有，不能从会话字段反推。
  type ProviderOptions = ConstructorParameters<typeof BossCdpSessionProvider>[0];
  const constructors = providers.map(([key, Provider]) =>
    vi.spyOn(builtinPlatformPlugins[key], 'Provider').mockImplementation(function (
      options: ProviderOptions,
    ) {
      return new Provider(options);
    }),
  );
  const worker = createProductionTaskApplication({
    dataRoot: db.path,
    platformRequestIntervalMs: interval,
    platformBatchesPerRun: 2,
    platformRequestIntervalMsByProvider: overrides,
  });
  const queue = new SqliteTaskRepository(db.client);
  try {
    const request = worker.request;
    if (!request) throw new Error('缺少生产任务入口');
    // 1、通过同一个执行器验证四个平台分别完成两批采集。
    for (const [provider] of providers) {
      const run = async (
        payload:
          | { action: 'connect'; search: { keyword: string } }
          | { action: 'acquire'; generation: number },
      ): Promise<ReturnType<typeof queue.get>> => {
        const taskType = 'platform.' + provider;
        const { taskId } = z
          .object({ taskId: z.uuid() })
          .parse(
            request('enqueue', { taskType, payload, idempotencyKey: provider + payload.action }),
          );
        expect(await worker.engine.runOnce(taskType)).toBe(true);
        const task = queue.get(parseId(taskId, 'Task'));
        expect(task?.status).toBe('succeeded');
        return task;
      };
      const connect = await run({ action: 'connect', search: { keyword: '研发' } });
      const { generation } = z.object({ generation: z.number() }).parse(connect?.result);
      const acquired = await run({ action: 'acquire', generation });
      expect(acquired?.result).toMatchObject({
        savedCount: 2,
        hasMore: true,
        progress: { batchNumber: 2, batchLimit: 2 },
      });
    }
    const options = constructors.map((constructor) => constructor.mock.calls[0]?.[0]);
    expect(options.map((option) => option?.requestIntervalMs)).toEqual([
      overrides.boss ?? interval,
      overrides.zhilian ?? interval,
      overrides['51job'] ?? interval,
      overrides.liepin ?? interval,
    ]);
    // 2、四平台必须由生产装配注入同一个管理器，而不是只在诊断中共享 Socket。
    const connectionManagers = options.map((option) => option?.connections);
    expect(connectionManagers[0]).toBeDefined();
    expect(new Set(connectionManagers).size).toBe(1);
  } finally {
    await worker.close();
    vi.restoreAllMocks();
  }
});

it('CLI 和 Web 使用同一队列分配，平台任务按浏览器连接互斥', async () => {
  const queues = async (create: typeof cliApplication): Promise<Record<string, string>> => {
    const root = await createTemporaryDataRoot();
    const registration = vi.spyOn(HandlerRegistry.prototype, 'register');
    const bootstrap = resolveBootstrapConfig({
      cli: { dataRoot: root.path },
      environment: {},
      cwd: root.path,
    });
    const config = resolveAppConfig({ bootstrap, environment: {} });
    let application: ReturnType<typeof create> | undefined;
    try {
      application = create({
        dataRoot: root.path,
        periodicEnabled: false,
        mail: {
          modelMode: 'off',
          mailboxConfigPath: config.bootstrap.mailboxConfigPath.value,
          credentialPath: config.bootstrap.mailboxCredentialPath.value,
          credentialKeyPath: config.bootstrap.mailboxCredentialKeyPath.value,
        },
      });

      const handlers = registration.mock.calls.map(([handler]) => handler);
      for (const handler of handlers) {
        if (handler.queueKey === 'platform.acquisition') {
          expect(handler.defaultQueueConcurrency).toBe(4);
          expect(handler.executionAffinity).toBe(handler.taskType.replace('.', ':'));
          expect(handler.executionAffinityGroup).toBe('platform.cdp');
        }
      }
      return Object.fromEntries(handlers.map((h) => [h.taskType, h.queueKey ?? h.taskType]));
    } finally {
      registration.mockRestore();
      await application?.close();
      await root.cleanup();
    }
  };
  const web = await queues(createProductionTaskApplication);
  expect(await queues(cliApplication)).toEqual(web);
  expect(Object.keys(web)).not.toContain('ai.reply');
  for (const key of platformProviderKeys)
    expect(web['platform.' + key]).toBe('platform.acquisition');
  expect(web).toMatchObject({
    'match.score-job': 'match.scoring',
    'match.score-batch': 'match.scoring',
    'resume.export.pdf@v1': 'file.io',
    'maintenance.backup': 'file.io',
  });
});
