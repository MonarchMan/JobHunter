#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import {
  platformDefinitions,
  platformProviderKeys,
  type PlatformProviderKey,
} from '@jobhunter/recruitment/contracts/platform';
import path from 'node:path';
import { Command, Option } from 'commander';
import {
  bossCommandSchema,
  createPlatformTaskHandler,
} from '@jobhunter/recruitment/platform-application/platforms';
import { HandlerRegistry, TaskService } from '@jobhunter/common/tasks';
import {
  platformRetentionCommandSchema,
  createPlatformRetentionTaskHandler,
} from '@jobhunter/recruitment/platform-application/platform-retention';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import { SystemIdGenerator, utcInstant, parseId } from '@jobhunter/common/domain';
import { loadRuntimeConfig } from './runtime-config.js';
import {
  ensureConfiguredTaskHost,
  finishConfiguredTaskHost,
  acquireTaskServiceLock,
  withTaskServiceOwnership,
} from '@jobhunter/common/task-host-runtime';

/** CLI 仅提交动作或读取脱敏结果；凭据读取与网络执行始终由 Worker 完成。 */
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
  const submit = async (payload: unknown, taskType = `platform.${provider()}`): Promise<void> => {
    // 1、先校验输入，再使用统一配置打开数据库。
    const parsed =
      taskType === 'platform.retention'
        ? platformRetentionCommandSchema.parse(payload)
        : bossCommandSchema.parse(payload);
    const config = await loadRuntimeConfig({
      argv: process.argv.slice(2),
      workspaceRoot: path.resolve(import.meta.dirname, '../../..'),
    });
    const database = openSqliteDatabase({ dataRoot: config.bootstrap.dataRoot.value });
    try {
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
    .option('--city <code>', '智联城市编号，省略表示不限城市')
    .addOption(
      new Option(
        '--acquisition-mode <mode>',
        'BOSS／猎聘：默认 browser 使用官网页面；http 仅供显式调试',
      ).choices(['http', 'browser']),
    )
    .action(
      async (options: {
        portFile?: string;
        targetId?: string;
        keyword?: string;
        city?: string;
        acquisitionMode?: 'http' | 'browser';
      }) => {
        // 1、BOSS 和猎聘由连接器默认选择浏览器模式，独立 HTTP 须显式选择。
        if (options.acquisitionMode && platformDefinitions[provider()].modes.length === 1)
          throw new Error('acquisition-mode is only available for BOSS and Liepin');
        // 2、日常从资料取得词集；显式调试词不能与借用旧标签页混用。
        const { keyword, city, ...connection } = options;
        if ((keyword !== undefined || city !== undefined) && options.targetId)
          throw new Error('Search options require automatic connection');
        if (provider() === 'liepin' && options.targetId && options.acquisitionMode !== 'http')
          throw new Error('Liepin --target-id requires --acquisition-mode http');
        if (city !== undefined && (provider() !== 'zhilian' || keyword === undefined))
          throw new Error('--city requires Zhilian --keyword');
        if (provider() === 'boss' && options.acquisitionMode === 'http' && keyword !== undefined)
          throw new Error('BOSS keyword search requires browser mode');
        await submit({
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
      await submit(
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
      await submit(
        { action: 'enable', confirmationToken: options.confirmationToken },
        'platform.retention',
      );
    });
  for (const action of ['disable', 'status'] as const)
    program.command(`retention-${action}`).action(async () => {
      await submit({ action }, 'platform.retention');
    });
  program
    .command('touch <jobId>')
    .description('明确标记用户交互，延长平台职位保留时间')
    .action(async (jobId: string) => {
      await submit({ action: 'touch', jobId }, 'platform.retention');
    });
  for (const action of ['next', 'disconnect'] as const)
    program
      .command(action)
      .requiredOption('--generation <number>')
      .action(async (options: { generation: string }) => {
        await submit({ action, generation: Number(options.generation) });
      });
  program
    .command('detail <externalJobId>')
    .requiredOption('--generation <number>')
    .action(async (externalJobId: string, options: { generation: string }) => {
      await submit({ action: 'detail', externalJobId, generation: Number(options.generation) });
    });
  program
    .command('resume')
    .description('仅 BOSS HTTP：确认官网正常后，恢复原进程内未完成批次，不重抓已保存详情')
    .requiredOption('--generation <number>')
    .requiredOption('--source-task-id <id>')
    .requiredOption('--browser-recovered', '明确确认官网已经恢复正常')
    .action(
      async (options: { generation: string; sourceTaskId: string; browserRecovered: boolean }) => {
        if (provider() !== 'boss') throw new Error('resume is only available for BOSS');
        await submit({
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
