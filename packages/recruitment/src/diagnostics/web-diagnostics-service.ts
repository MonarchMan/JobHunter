import { parseId } from '@jobhunter/common/domain';
import {
  webAgentRunDetailSchema,
  webDiagnosticsSchema,
  webTaskMutationSchema,
  webTaskSchema,
  webTaskChildrenSchema,
  type WebTaskChildren,
  type WebJobDetailBatch,
  type WebAgentRunDetail,
  type WebAgentRunSummary,
  type WebDiagnostics,
  type WebTask,
  type WebTaskMutation,
} from '@jobhunter/recruitment/contracts/web';
import {
  webPagination,
  webTaskAcceptedSchema,
  type WebTaskAccepted,
} from '@jobhunter/common/web-contracts';
import type { TaskRecord } from '@jobhunter/common/tasks';
import type { TaskService } from '@jobhunter/common/tasks';

/** 应用层数据结构或端口契约。 */
export interface WebDiagnosticsRepository {
  /** 批量读取当前页普通任务及关联来源信息，不返回执行 payload。 */
  getTaskDetails(ids: readonly string[]): readonly WebTask[];
  /** 按稳定顺序读取批次成员；省略 limit 仅用于事务内批量重试。 */
  listTaskBatchChildren(input: {
    readonly runId: string;
    readonly failedOnly?: boolean;
    readonly limit?: number;
    readonly offset?: number;
  }): { readonly ids: readonly string[]; readonly total: number };
  /** 批次重试复用子任务重试日志；操作成功后，同令牌不再扩展到新失败项。 */
  hasTaskBatchRetry(runId: string, token: string): boolean;
  /** 将批次快照、资格校验与重新入队作为一个短写事务提交。 */
  transaction<T>(action: () => T): T;
  /** 时间边界为 UTC 毫秒、含首不含尾；先筛选完整批次再分页计数。 */
  listTaskEntries(input: {
    readonly batchRunId?: string;
    readonly since?: number;
    readonly before?: number;
    readonly status?: TaskRecord['status'] | 'warning';
    readonly taskType?: string;
    readonly limit: number;
    readonly offset: number;
  }): {
    readonly items: readonly WebTaskListEntry[];
    readonly total: number;
  };
  /** 与任务列表共用时间窗口，按 Agent 开始时间筛选并统计总数。 */
  listAgentRuns(input: {
    readonly limit: number;
    readonly offset: number;
    readonly since?: number;
    readonly before?: number;
  }): {
    readonly items: readonly WebAgentRunSummary[];
    readonly total: number;
  };
  getAgentRun(id: string): WebAgentRunDetail | null;
}

/** 应用层使用的类型约束。 */
export type WebTaskListEntry =
  | { readonly kind: 'task'; readonly taskId: string }
  | {
      readonly kind: 'source_job_detail_batch';
      readonly attemptCount: number;
      readonly id: string;
      readonly status: TaskRecord['status'];
      readonly createdAt: number;
      readonly startedAt: number | null;
      readonly finishedAt: number | null;
      readonly cancelRequested: boolean;
      readonly batch: WebJobDetailBatch;
    };

/** 应用层使用的类型约束。 */
export type WebTaskMutationResult =
  | { readonly kind: 'task'; readonly task: WebTask }
  | { readonly kind: 'accepted'; readonly task: WebTaskAccepted }
  | { readonly kind: 'batch_accepted'; readonly retried: number; readonly deduplicated: boolean }
  | { readonly kind: 'not_found' };

/** 执行应用层的解析、转换或编排辅助逻辑。 */
function instant(value: number | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

/** 执行应用层的解析、转换或编排辅助逻辑。 */
function presentTaskEntry(
  entry: WebTaskListEntry,
  details: ReadonlyMap<string, WebTask>,
): WebTask | null {
  if (entry.kind === 'task') {
    return details.get(entry.taskId) ?? null;
  }
  return webTaskSchema.parse({
    kind: entry.kind,
    id: entry.id,
    taskType: 'source.job-detail',
    status: entry.status,
    attemptCount: entry.attemptCount,
    errorCategory: entry.batch.counts.failed > 0 ? 'batch_partial_failure' : null,
    errorSummary:
      entry.batch.counts.failed > 0
        ? `${String(entry.batch.counts.failed)} 个职位详情任务失败。`
        : null,
    cancelRequested: entry.cancelRequested,
    createdAt: new Date(entry.createdAt).toISOString(),
    startedAt: instant(entry.startedAt),
    finishedAt: instant(entry.finishedAt),
    sourceSync: null,
    jobDetailBatch: entry.batch,
    syncScoring: null,
  });
}

/** Exposes operational metadata only; task payloads and Agent inputs/outputs stay private. */
/** 执行应用层的解析、转换或编排辅助逻辑。 */
export class WebDiagnosticsService {
  readonly #tasks: TaskService;
  readonly #repository: WebDiagnosticsRepository;

  public constructor(input: {
    readonly tasks: TaskService;
    readonly repository: WebDiagnosticsRepository;
  }) {
    this.#tasks = input.tasks;
    this.#repository = input.repository;
  }

  /** 执行应用组件对外暴露的操作。 */
  public list(
    input: {
      readonly since?: number;
      readonly before?: number;
      readonly status?: TaskRecord['status'] | 'warning';
      readonly taskType?: string;
      readonly taskPage?: number;
      readonly agentPage?: number;
      readonly pageSize?: number;
      readonly taskPageSize?: number;
      readonly agentPageSize?: number;
    } = {},
  ): WebDiagnostics {
    const taskPageSize = input.taskPageSize ?? input.pageSize ?? 25;
    const agentPageSize = input.agentPageSize ?? input.pageSize ?? 25;
    const taskPage = input.taskPage ?? 1;
    const agentPage = input.agentPage ?? 1;
    const timeFilter = {
      ...(input.since !== undefined ? { since: input.since } : {}),
      ...(input.before !== undefined ? { before: input.before } : {}),
    };
    const taskFilter = {
      ...timeFilter,
      ...(input.status ? { status: input.status } : {}),
      ...(input.taskType ? { taskType: input.taskType } : {}),
    };
    let taskPageResult = this.#repository.listTaskEntries({
      ...taskFilter,
      limit: taskPageSize,
      offset: (taskPage - 1) * taskPageSize,
    });
    const taskPagination = webPagination(taskPageResult.total, taskPage, taskPageSize);
    if (taskPagination.current !== taskPage) {
      taskPageResult = this.#repository.listTaskEntries({
        ...taskFilter,
        limit: taskPageSize,
        offset: (taskPagination.current - 1) * taskPageSize,
      });
    }
    let agentPageResult = this.#repository.listAgentRuns({
      ...timeFilter,
      limit: agentPageSize,
      offset: (agentPage - 1) * agentPageSize,
    });
    const agentPagination = webPagination(agentPageResult.total, agentPage, agentPageSize);
    if (agentPagination.current !== agentPage) {
      agentPageResult = this.#repository.listAgentRuns({
        ...timeFilter,
        limit: agentPageSize,
        offset: (agentPagination.current - 1) * agentPageSize,
      });
    }
    // 1、确定有效页后一次性读取普通任务，避免逐条查询任务及同步运行。
    const details = new Map(
      this.#repository
        .getTaskDetails(
          taskPageResult.items.flatMap((entry) => (entry.kind === 'task' ? [entry.taskId] : [])),
        )
        .map((task) => [task.id, task]),
    );
    // 2、按原分页顺序合并普通任务与批次，统一校验安全展示契约。
    return webDiagnosticsSchema.parse({
      tasks: taskPageResult.items
        .map((entry) => presentTaskEntry(entry, details))
        .filter((task): task is WebTask => task !== null)
        .map((task) => this.#withExecution(task)),
      taskPagination,
      agentRuns: agentPageResult.items,
      agentPagination,
    });
  }

  /** 执行应用组件对外暴露的操作。 */
  public getTask(id: string): WebTask | null {
    const task = this.#repository.getTaskDetails([parseId(id, 'Task')])[0];
    return task ? this.#withExecution(task) : null;
  }

  /** 真实任务按 Handler 判断独立执行能力；外部流程链接只负责导航。 */
  #withExecution(task: WebTask): WebTask {
    return {
      ...task,
      queueManaged: task.kind === 'task' && this.#tasks.hasHandler(task.taskType),
      managementHref:
        task.taskType === 'interview.experience-research' ? `/interview/research/${task.id}` : null,
    };
  }

  /** 按同步运行 ID 读取合成批次；不与普通任务 ID 混用。 */
  public getTaskBatch(id: string): WebTask | null {
    const [entry] = this.#repository.listTaskEntries({
      batchRunId: parseId(id, 'SourceRun'),
      limit: 1,
      offset: 0,
    }).items;
    return entry?.kind === 'source_job_detail_batch' ? presentTaskEntry(entry, new Map()) : null;
  }

  /** 批次展开时才分页读取子任务；保持与列表相同的脱敏字段和状态语义。 */
  public listTaskBatchChildren(id: string, page = 1): WebTaskChildren | null {
    if (!Number.isSafeInteger(page) || page < 1) throw new TypeError('Invalid task page.');
    if (!this.getTaskBatch(id)) return null;
    const pageSize = 25;
    const read = (current: number): ReturnType<WebDiagnosticsRepository['listTaskBatchChildren']> =>
      this.#repository.listTaskBatchChildren({
        runId: id,
        limit: pageSize,
        offset: (current - 1) * pageSize,
      });
    let result = read(page);
    const pagination = webPagination(result.total, page, pageSize);
    if (pagination.current !== page) result = read(pagination.current);
    const details = new Map(
      this.#repository.getTaskDetails(result.ids).map((task) => [task.id, task]),
    );
    return webTaskChildrenSchema.parse({
      tasks: result.ids.flatMap((taskId) => {
        const task = details.get(taskId);
        return task ? [this.#withExecution(task)] : [];
      }),
      pagination,
    });
  }

  /** 仅重试同一快照中的失败项，任何入队失败均回滚，避免重复请求扩大作用范围。 */
  #retryBatch(id: string, token: string): WebTaskMutationResult {
    return this.#repository.transaction(() => {
      if (!this.getTaskBatch(id)) return { kind: 'not_found' };
      const batchToken = `batch:${token}`;
      if (this.#repository.hasTaskBatchRetry(id, batchToken))
        return { kind: 'batch_accepted', retried: 0, deduplicated: true };
      const { ids } = this.#repository.listTaskBatchChildren({ runId: id, failedOnly: true });
      for (const taskId of ids) {
        const result = this.#tasks.retryFailed(parseId(taskId, 'Task'), batchToken);
        // 同并发键仍有其他活跃任务时不接受半批结果，调用者可稍后重试。
        if (result.kind === 'concurrency_conflict')
          throw new TypeError('A conflicting task is still active.');
      }
      return { kind: 'batch_accepted', retried: ids.length, deduplicated: false };
    });
  }

  /** 执行应用组件对外暴露的操作。 */
  public getAgentRun(id: string): WebAgentRunDetail | null {
    const run = this.#repository.getAgentRun(id);
    return run ? webAgentRunDetailSchema.parse(run) : null;
  }

  /** 执行应用组件对外暴露的操作。 */
  public mutate(input: WebTaskMutation): WebTaskMutationResult {
    const mutation = webTaskMutationSchema.parse(input);
    if (mutation.kind === 'retry_batch')
      return this.#retryBatch(mutation.taskId, mutation.idempotencyToken);
    const taskId = parseId(mutation.taskId, 'Task');
    const current = this.#tasks.get(taskId);
    if (!current) return { kind: 'not_found' };
    // 1、根据执行归属保护没有 Handler 的审计和外部流程记录。
    if (!this.#tasks.hasHandler(current.taskType))
      throw new TypeError('This record is read-only because it is managed outside the task queue.');
    if (mutation.kind === 'cancel') {
      const result = this.#tasks.cancel(taskId);
      const task = result.kind === 'not_found' ? null : this.getTask(result.task.id);
      return task ? { kind: 'task', task } : { kind: 'not_found' };
    }
    const result = this.#tasks.retryFailed(taskId, mutation.idempotencyToken);
    return {
      kind: 'accepted',
      task: webTaskAcceptedSchema.parse({
        taskId: result.task.id,
        status: result.task.status,
        deduplicated: result.kind !== 'enqueued',
        statusUrl: `/api/tasks/${result.task.id}`,
      }),
    };
  }
}
