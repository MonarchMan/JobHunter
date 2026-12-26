#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { SqliteExtensionPreferences } from '@jobhunter/recruitment/persistence/extension-preferences';
import {
  platformCommandSchema,
  platformDefinitions,
  platformModes,
  platformProviderKeys,
  type PlatformMode,
  type PlatformProviderKey,
} from '@jobhunter/recruitment/contracts/platform';
import path from 'node:path';
import { Command, Option } from 'commander';
import { createPlatformTaskHandler } from '@jobhunter/recruitment/platform-application/platforms';
import { HandlerRegistry, TaskService } from '@jobhunter/common/tasks';
import {
  platformRetentionCommandSchema,
  createPlatformRetentionTaskHandler,
  previewPlatformRetention,
} from '@jobhunter/recruitment/platform-application/platform-retention';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { SqliteRuntimeReferenceReader } from '@jobhunter/common/persistence/runtime-reference-reader';
import { SqliteMatchingResourceReferenceReader } from '@jobhunter/matching/persistence/resource-reference-reader';
import { SqlitePlatformRetentionRepository } from '@jobhunter/recruitment/persistence/platform-retention-repository';
import { SqliteUserResourceReferenceReader } from '@jobhunter/user/persistence/resource-reference-reader';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import { SystemIdGenerator, utcInstant, parseId } from '@jobhunter/common/domain';
import { loadRuntimeConfig } from './runtime-config.js';
import {
  ensureConfiguredTaskHost,
  finishConfiguredTaskHost,
  acquireTaskServiceLock,
  withTaskServiceOwnership,
} from '@jobhunter/common/task-host-runtime';

/** 本地预览直接返回影响范围；实际清理、凭据读取与网络执行始终由 Worker 完成。 */
async function run(): Promise<void> {
  const program = new Command()
    .name('platform')
    .option('--data-root <path>')
    .addOption(
      new Option('--provider <provider>', '招聘平台（默认按第一份个人资料的具体意向岗位搜索）')
        .choices([...platformProviderKeys])
        .default('boss'),
    );
  /** Commander 白名单校验后的平台键；默认兼容旧 BOSS 命令。 */
  const provider = (): PlatformProviderKey =>
    program.opts<{ provider: PlatformProviderKey }>().provider;
  const runCommand = async (
    payload: unknown,
    taskType = `platform.${provider()}`,
  ): Promise<void> => {
    // 1、先校验输入，再使用统一配置打开数据库。
    const parsed =
      taskType === 'platform.retention'
        ? platformRetentionCommandSchema.parse(payload)
        : platformCommandSchema(provider()).parse(payload);
    const config = await loadRuntimeConfig({
      argv: process.argv.slice(2),
      workspaceRoot: path.resolve(import.meta.dirname, '../../..'),
    });
    const database = openSqliteDatabase({ dataRoot: config.bootstrap.dataRoot.value });
    try {
      // 1.a、预览与 Worker 复核相同的保护引用，只保存确认令牌，不启动任务宿主。
      if (parsed.action === 'preview') {
        const { client } = database;
        const repository = new SqlitePlatformRetentionRepository(client, [
          new SqliteRuntimeReferenceReader(client),
          new SqliteUserResourceReferenceReader(client),
          new SqliteMatchingResourceReferenceReader(client),
        ]);
        const result = previewPlatformRetention(repository, parsed.policy, Date.now());
        console.log(JSON.stringify(result));
        return;
      }
      if (
        taskType !== 'platform.retention' &&
        parsed.action !== 'disconnect' &&
        !new SqliteExtensionPreferences(database.client).platform(provider()).enabled
      )
        throw new Error('该平台扩展已禁用。');
      await ensureConfiguredTaskHost(config, {
        entry: new URL(
          import.meta.url.endsWith('.ts') ? './task-thread-main.ts' : './task-thread-main.js',
          import.meta.url,
        ),
      });
      // 2、复用相同任务定义；CLI 不允许执行处理器。
      const registry = new HandlerRegistry();
      registry.register(
        createPlatformRetentionTaskHandler({
          execute: () => {
            throw new Error('Worker required.');
          },
        }),
      );
      registry.register(
        createPlatformTaskHandler(provider(), {
          execute() {
            return Promise.reject(new Error('Worker required'));
          },
        }),
      );
      const tasks = new TaskService(
        {
          queue: new SqliteTaskRepository(database.client),
          clock: { now: () => utcInstant(Date.now()) },
          ids: new SystemIdGenerator(),
        },
        registry,
      );
      console.log(
        JSON.stringify(
          tasks.enqueue({
            taskType,
            payload: parsed,
            idempotencyKey: `${provider()}:${randomUUID()}`,
          }),
        ),
      );
    } finally {
      database.close();
    }
  };
  program
    .command('connect')
    .description('自动创建平台专用搜索页，默认读取个人资料；keyword 与 target-id 仅供显式调试')
    .option('--port-file <path>')
    .option('--target-id <id>')
    .option('--keyword <text>', '调试单个搜索关键词，覆盖本次资料词集')
    .option('--city <code>', '支持城市条件的平台可指定城市编号')
    .addOption(
      new Option('--acquisition-mode <mode>', '对支持模式切换的平台显式选择连接模式').choices([
        ...platformModes,
      ]),
    )
    .action(
      async (options: {
        portFile?: string;
        targetId?: string;
        keyword?: string;
        city?: string;
        acquisitionMode?: PlatformMode;
      }) => {
        // 命令行单独接受城市选项，转换时不能静默丢弃缺少关键词的城市。
        const { keyword, city, ...connection } = options;
        if (
          city !== undefined &&
          (keyword === undefined || !platformDefinitions[provider()].supportsCity)
        )
          throw new Error('--city requires --keyword and a platform with city support');
        await runCommand({
          action: 'connect',
          ...connection,
          ...(keyword !== undefined
            ? { search: { keyword, city: city ?? '' } }
            : options.targetId || options.acquisitionMode === 'http'
              ? {}
              : { profileSearch: true }),
        });
      },
    );
  program
    .command('retention-preview')
    .option('--days <number>', '保留天数', '30')
    .option('--interval-hours <number>', '清理间隔小时', '6')
    .action(async (options: { days: string; intervalHours: string }) => {
      await runCommand(
        {
          action: 'preview',
          policy: {
            retentionDays: Number(options.days),
            intervalHours: Number(options.intervalHours),
          },
        },
        'platform.retention',
      );
    });
  program
    .command('retention-enable')
    .requiredOption('--confirmation-token <token>', '预览返回的确认令牌；启用不可撤销的自动删除')
    .action(async (options: { confirmationToken: string }) => {
      await runCommand(
        { action: 'enable', confirmationToken: options.confirmationToken },
        'platform.retention',
      );
    });
  for (const action of ['disable', 'status'] as const)
    program.command(`retention-${action}`).action(async () => {
      await runCommand({ action }, 'platform.retention');
    });
  program
    .command('touch <jobId>')
    .description('明确标记用户交互，延长平台职位保留时间')
    .action(async (jobId: string) => {
      await runCommand({ action: 'touch', jobId }, 'platform.retention');
    });
  for (const action of ['next', 'disconnect'] as const)
    program
      .command(action)
      .requiredOption('--generation <number>')
      .action(async (options: { generation: string }) => {
        await runCommand({ action, generation: Number(options.generation) });
      });
  program
    .command('detail <externalJobId>')
    .requiredOption('--generation <number>')
    .action(async (externalJobId: string, options: { generation: string }) => {
      await runCommand({ action: 'detail', externalJobId, generation: Number(options.generation) });
    });
  program
    .command('resume')
    .description('仅 BOSS HTTP：确认官网正常后，恢复原进程内未完成批次，不重抓已保存详情')
    .requiredOption('--generation <number>')
    .requiredOption('--source-task-id <id>')
    .requiredOption('--browser-recovered', '明确确认官网已经恢复正常')
    .action(
      async (options: { generation: string; sourceTaskId: string; browserRecovered: boolean }) => {
        await runCommand({
          action: 'resume',
          generation: Number(options.generation),
          sourceTaskId: options.sourceTaskId,
          browserRecovered: options.browserRecovered,
        });
      },
    );
  program.command('result <taskId>').action(async (taskId: string) => {
    const config = await loadRuntimeConfig({
      argv: process.argv.slice(2),
      workspaceRoot: path.resolve(import.meta.dirname, '../../..'),
    });
    const database = openSqliteDatabase({
      dataRoot: config.bootstrap.dataRoot.value,
      runMigrations: false,
    });
    try {
      const task = new SqliteTaskRepository(database.client).get(parseId(taskId, 'Task'));
      if (!task || ![`platform.${provider()}`, 'platform.retention'].includes(task.taskType))
        throw new Error('Platform task not found');
      console.log(JSON.stringify(task));
    } finally {
      database.close();
    }
  });
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    await program.parseAsync();
    return;
  }
  const hostConfig = await loadRuntimeConfig({
    argv: process.argv.slice(2),
    workspaceRoot: path.resolve(import.meta.dirname, '../../..'),
  });
  const release = acquireTaskServiceLock(hostConfig.bootstrap.dataRoot.value, 'cli');
  if (!release) throw new Error('同一数据目录已有运行宿主。');
  try {
    await withTaskServiceOwnership(hostConfig.bootstrap.dataRoot.value, async () => {
      try {
        await program.parseAsync();
      } finally {
        await finishConfiguredTaskHost(hostConfig);
      }
    });
  } finally {
    release();
  }
}
// 3、错误不输出可能含凭据的底层异常或输入值。
await run().catch(() => {
  console.error('Platform command failed; check arguments, Worker and database.');
  process.exitCode = 1;
});
