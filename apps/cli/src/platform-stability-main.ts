#!/usr/bin/env node
import { configureDirectNetwork } from '@jobhunter/common/config/direct-network';
import {
  platformProviderKeys,
  type PlatformProviderKey,
} from '@jobhunter/recruitment/contracts/platform';
import path from 'node:path';
import { Command, Option } from 'commander';
import { createPlatformTaskHandler } from '@jobhunter/recruitment/platform-application/platforms';
import { SqliteExtensionPreferences } from '@jobhunter/recruitment/persistence/extension-preferences';
import { HandlerRegistry, TaskService } from '@jobhunter/common/tasks';
import { observePlatformRound } from '@jobhunter/recruitment/platform-application/platform-observation';
import { openSqliteDatabase } from '@jobhunter/common/persistence/connection';
import { SqliteTaskRepository } from '@jobhunter/common/persistence/tasks';
import { SqlitePlatformRepository } from '@jobhunter/recruitment/persistence/platform-repository';
import { SystemIdGenerator, utcInstant } from '@jobhunter/common/domain';
import { loadRuntimeConfig } from './runtime-config.js';
import {
  ensureConfiguredTaskHost,
  finishConfiguredTaskHost,
  acquireTaskServiceLock,
  withTaskServiceOwnership,
} from '@jobhunter/common/task-host-runtime';

/** 单轮观察只提交所选平台任务，各平台分别调度、分别停止，不建立 CDP。 */
async function main(): Promise<void> {
  const program = new Command()
    .addOption(
      new Option('--provider <provider>').choices([...platformProviderKeys]).default('boss'),
    )
    .requiredOption('--data-root <path>')
    .requiredOption('--generation <number>')
    .requiredOption('--round <number>')
    .requiredOption('--not-before <iso>')
    .requiredOption('--deadline <iso>');
  program.parse();
  const options = program.opts<{
    provider: PlatformProviderKey;
    dataRoot: string;
    generation: string;
    round: string;
    notBefore: string;
    deadline: string;
  }>();
  const generation = Number(options.generation),
    round = Number(options.round);
  const notBefore = Date.parse(options.notBefore),
    deadline = Date.parse(options.deadline);
  // 1、兼容 BOSS 默认值；每个平台独立执行 0～4 轮，不等待数小时或创建调度。
  if (
    !path.isAbsolute(options.dataRoot) ||
    !Number.isSafeInteger(generation) ||
    generation < 1 ||
    !Number.isInteger(round) ||
    round < 0 ||
    round > 4 ||
    !Number.isFinite(notBefore) ||
    !Number.isFinite(deadline) ||
    deadline <= notBefore
  )
    throw new Error('Invalid observation bounds.');
  if (Date.now() < notBefore || Date.now() >= deadline)
    throw new Error('Outside observation window.');
  const hostConfig = await loadRuntimeConfig({
    argv: process.argv.slice(2),
    workspaceRoot: path.resolve(import.meta.dirname, '../../..'),
  });
  const release = acquireTaskServiceLock(hostConfig.bootstrap.dataRoot.value, 'cli');
  if (!release) throw new Error('同一数据目录已有运行宿主。');
  try {
    await withTaskServiceOwnership(hostConfig.bootstrap.dataRoot.value, async () => {
      const database = openSqliteDatabase({ dataRoot: options.dataRoot, runMigrations: false });
      try {
        if (!new SqliteExtensionPreferences(database.client).platform(options.provider).enabled)
          throw new Error('平台扩展已禁用。');
        const workspaceRoot = path.resolve(import.meta.dirname, '../../..');
        const config = await loadRuntimeConfig({ argv: process.argv.slice(2), workspaceRoot });
        await ensureConfiguredTaskHost(config, {
          entry: new URL(
            import.meta.url.endsWith('.ts') ? './task-thread-main.ts' : './task-thread-main.js',
            import.meta.url,
          ),
        });
        const repository = new SqlitePlatformRepository(database.client, options.provider);
        const registry = new HandlerRegistry();
        registry.register(
          createPlatformTaskHandler(options.provider, {
            execute: () => Promise.reject(new Error('Worker required.')),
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
        // 2、只检验本轮已提交事实，不补发详情，不将其他平台／官网记录作为本轮失败。
        const result = await observePlatformRound({
          provider: options.provider,
          generation,
          round,
          deadline,
          tasks,
          connection: () => repository.snapshot(),
          verifySaved: (batch, task) => {
            if (
              batch.savedCount === undefined ||
              !repository.verifyObservedBatch(task.id, batch.savedCount)
            )
              throw new Error('Persistence invariant failed.');
          },
        });
        console.log(
          JSON.stringify({ ...result, generation, observedAt: new Date().toISOString() }),
        );
      } finally {
        try {
          await finishConfiguredTaskHost(hostConfig);
        } finally {
          database.close();
        }
      }
    });
  } finally {
    release();
  }
}

// 3、错误来自固定本地检查；不回显上游异常、请求或认证上下文。
configureDirectNetwork();
await main().catch((error: unknown) => {
  const allowed = [
    'Invalid observation bounds.',
    '平台扩展已禁用。',
    'Outside observation window.',
    'Previous observation did not complete; observation stopped.',
  ];
  console.error(
    error instanceof Error && allowed.includes(error.message)
      ? error.message
      : 'Platform observation stopped; check window, prior round and platform task diagnostics.',
  );
  process.exitCode = 1;
});
