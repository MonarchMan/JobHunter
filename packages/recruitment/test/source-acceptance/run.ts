import { appendFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { loadRuntimeAppConfig, type RuntimeAppConfigInput } from '@jobhunter/common/config/index';
import { parseId } from '@jobhunter/common/domain';
import { SqliteRuntimeReferenceReader } from '@jobhunter/common/persistence/runtime-reference-reader';
import {
  createTaskRuntime,
  type TaskApplication,
  type TaskRuntimeContext,
} from '@jobhunter/common/task-runtime';
import { platformProviderKeys } from '@jobhunter/recruitment/contracts/platform';
import { ExtensionService } from '../../src/extensions/catalog.js';
import { SqliteExtensionPreferences } from '../../src/persistence/extension-preferences.js';
import type { SourceComposition } from '../../src/sources/catalog/runtime.js';
import { createSourcePageClient } from '../../src/tasks/browser-source.js';
import { createRecruitmentTasks } from '../../src/tasks/index.js';
import { inspectRound, inspectScan, type RoundEvidence } from './evidence.js';
import { checkPartitionIds } from './expectations.js';
import { selectSources, type AcceptanceTarget, type parseSelection } from './selection.js';

/** 仅领取一次。重试等待、验证与限流都终止本次验收，不在测试里继续请求。 */
async function execute(
  worker: TaskApplication,
  ctx: TaskRuntimeContext,
  type: 'source.sync' | 'source.job-detail',
  id: string,
): Promise<void> {
  const claimed = await worker.engine.runOnce(type);
  const task = ctx.tasks.get(parseId(id, 'Task'));
  if (!claimed || task?.status !== 'succeeded')
    throw new Error(
      `${type} ${id} ${task?.status ?? 'missing'} ${task?.errorCategory ?? ''}`.trim(),
    );
}

/** 一轮等于一次完整同步及其派生的详情批次。不得复用上一轮的任务或凭旧库存判定成功。 */
async function runRound(
  worker: TaskApplication,
  ctx: TaskRuntimeContext,
  target: AcceptanceTarget,
  deferredVersion: string | null,
  round: number,
  previous: RoundEvidence | undefined,
  report: (event: object) => void,
): Promise<RoundEvidence> {
  const sourceId = target.source.id;
  const { task, kind } = ctx.tasks.enqueue({
    taskType: 'source.sync',
    payload: { sourceId, trigger: 'manual' },
    idempotencyKey: `acceptance:${sourceId}:${String(round)}`,
  });
  report({ event: 'start', taskId: task.id });
  if (kind !== 'enqueued') throw new Error('验收任务没有独立入队。');
  await execute(worker, ctx, 'source.sync', task.id);
  // 同步任务成功仍可能有部分覆盖，必须在发起下一次官网请求前停止。
  inspectScan(ctx, task.id, sourceId);

  // 同一轮最多派发一个详情批次，不消耗其他来源或前一轮的队列。
  const details = ctx.database.client
    .prepare<[string, string], string>(
      `SELECT id FROM tasks WHERE task_type='source.job-detail'
       AND json_extract(private_state,'$.sourceId')=? AND json_extract(private_state,'$.runId')=?`,
    )
    .pluck()
    .all(sourceId, task.id);
  if (details.length > 1) throw new Error('同一轮出现多个详情批次。');
  for (const taskId of details) {
    report({ event: 'detail', taskId });
    await execute(worker, ctx, 'source.job-detail', taskId);
  }
  return inspectRound(ctx, target, task.id, previous, deferredVersion);
}

/** 工作区提供官网间隔，验收库始终新建在独立目录，不能复用运行配置指向的数据库。 */
export async function runAcceptance(
  composition: SourceComposition,
  selection: ReturnType<typeof parseSelection>,
  workspace: Pick<RuntimeAppConfigInput, 'workspaceRoot' | 'environment'>,
  notify?: (line: string) => void,
): Promise<string> {
  // 1、先校验全部筛选项；无匹配时不创建运行资源。
  const targets = selectSources(composition, selection);
  // 1.a、按正式 Worker 的优先级读取官网间隔，配置中的数据目录仅用于定位 config.toml。
  const { officialRequestIntervalMs } = await loadRuntimeAppConfig({
    ...workspace,
    platformProviderKeys,
  });
  const parent = join(workspace.workspaceRoot, 'var', 'source-acceptance');
  mkdirSync(parent, { recursive: true });
  const dataRoot = mkdtempSync(join(parent, 'run-'));
  const path = join(dataRoot, 'report.jsonl');
  const write = (entry: object): void => {
    const line = JSON.stringify(entry);
    appendFileSync(path, line + '\n');
    notify?.(line);
  };
  write({ event: 'run', path, sources: targets.length, rounds: selection.rounds });
  const pageClient = createSourcePageClient();
  let worker: TaskApplication | undefined;
  try {
    // 2、在新库预置目标行业偏好，不加载个人资料、连接调试浏览器或触发评分。
    let context: TaskRuntimeContext | undefined;
    worker = createTaskRuntime({ dataRoot, periodicEnabled: false }, [
      (ctx) => {
        context = ctx;
        const db = ctx.database.client;
        const extensions = new ExtensionService(
          new SqliteExtensionPreferences(db),
          composition.packages,
        );
        for (const industry of new Set(targets.map((target) => target.industry)))
          extensions.set('industry.' + industry, true, () => undefined);
        return createRecruitmentTasks(ctx, {
          sourceComposition: composition,
          officialRequestIntervalMs: officialRequestIntervalMs.value,
          pageClient,
          references: [new SqliteRuntimeReferenceReader(db)],
          jobIntakePolicy: {
            isReady: () => true,
            accepts: () => true,
            allowedJobFamilies: () => [],
          },
          searchProvider: { plan: () => ({ profileVersionId: 'unused', keywords: [] }) },
        });
      },
    ]);
    if (!context) throw new Error('验收任务宿主未初始化。');
    const db = context.database.client;
    // 3、串行调用正式 Worker，保留各适配器的分页、访问预算及来源级缓存。
    const owners = new Map<string, string>();
    for (const target of targets) {
      const { channel, source, industry, protocol } = target;
      const { metadata } = composition.registry.resolve(source.adapterKey, source.config);
      const deferredVersion = metadata.capabilities.detail === 'deferred' ? metadata.version : null;
      db.prepare('UPDATE source_channels SET enabled=1 WHERE id=?').run(channel.id);
      db.prepare('UPDATE job_sources SET enabled=1 WHERE id=?').run(source.id);
      let previous: RoundEvidence | undefined;
      for (let round = 1; round <= selection.rounds; round++) {
        const report = (event: object): void => {
          write({ industry, protocol, source: source.adapterKey, round, ...event });
        };
        const current = await runRound(
          worker,
          context,
          target,
          deferredVersion,
          round,
          previous,
          report,
        );
        checkPartitionIds(owners, target, round, current.observations);
        report({ event: 'passed', ...current.summary });
        previous = current;
      }
    }
    write({ event: 'complete', rounds: selection.rounds, sources: targets.length });
    return path;
  } catch (error) {
    write({ event: 'failed', reason: error instanceof Error ? error.message : '验收异常' });
    throw error;
  } finally {
    try {
      await worker?.close();
    } finally {
      await pageClient.close();
    }
  }
}
