import { parseId } from '@jobhunter/common/domain';
import {
  webAgentRunDetailSchema,
  webDiagnosticsSchema,
  webTaskMutationSchema,
  type WebAgentRunDetail,
  type WebAgentRunSummary,
  type WebDiagnostics,
  type WebTask,
  type WebTaskMutation,
  type WebTaskOrder,
  type WebTaskFilterStatus,
} from '@jobhunter/recruitment/contracts/web';
import {
  webPagination,
  webTaskAcceptedSchema,
  type WebTaskAccepted,
} from '@jobhunter/common/web-contracts';
import type { TaskService } from '@jobhunter/common/tasks';
import type { TaskGroup } from '../contracts/task-presentation.js';
import type { MailboxSettingsService } from '../mail/application/mailbox-settings-service.js';

/** 任务过滤条件仅作用于任务列表，Agent 只复用时间窗口。 */
interface TaskFilters {
  readonly since?: number;
  readonly before?: number;
  readonly status?: WebTaskFilterStatus;
  readonly statuses?: readonly WebTaskFilterStatus[];
  readonly taskType?: string;
  readonly taskGroup?: TaskGroup;
  readonly taskQuery?: string;
  readonly taskOrder?: WebTaskOrder;
}

/** 应用层数据结构或端口契约。 */
export interface WebDiagnosticsRepository {
  /** 列表仅取展示摘要，单项详情才读取同步评分明细。 */
  getTaskDetails(ids: readonly string[], view?: 'list' | 'detail'): readonly WebTask[];
  /** 只读取选定任务关联的邮箱键，禁止向外返回任务载荷。 */
  taskMailboxKeys(ids: readonly string[]): ReadonlyMap<string, string>;
  /** 时间边界为 UTC 毫秒、含首不含尾；对完整筛选结果排序后分页。 */
  listTaskEntries(input: TaskFilters & { readonly limit: number; readonly offset: number }): {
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
export interface WebTaskListEntry {
  readonly kind: 'task';
  readonly taskId: string;
}

/** 应用层使用的类型约束。 */
export type WebTaskMutationResult =
  | { readonly kind: 'task'; readonly task: WebTask }
  | { readonly kind: 'accepted'; readonly task: WebTaskAccepted }
  | { readonly kind: 'not_found' };

/** Exposes operational metadata only; task payloads and Agent inputs/outputs stay private. */
/** 执行应用层的解析、转换或编排辅助逻辑。 */
export class WebDiagnosticsService {
  readonly #tasks: TaskService;
  readonly #repository: WebDiagnosticsRepository;
  readonly #mailboxes: Pick<MailboxSettingsService, 'displayAddresses'>;

  public constructor(input: {
    readonly tasks: TaskService;
    readonly repository: WebDiagnosticsRepository;
    readonly mailboxes: Pick<MailboxSettingsService, 'displayAddresses'>;
  }) {
    this.#tasks = input.tasks;
    this.#repository = input.repository;
    this.#mailboxes = input.mailboxes;
  }

  /** 执行应用组件对外暴露的操作。 */
  public list(
    input: TaskFilters & {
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
      ...(input.statuses
        ? { statuses: input.statuses }
        : input.status
          ? { status: input.status }
          : {}),
      ...(input.taskType ? { taskType: input.taskType } : {}),
      ...(input.taskGroup ? { taskGroup: input.taskGroup } : {}),
      ...(input.taskQuery ? { taskQuery: input.taskQuery } : {}),
      ...(input.taskOrder ? { taskOrder: input.taskOrder } : {}),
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
          taskPageResult.items.map((entry) => entry.taskId),
          'list',
        )
        .map((task) => [task.id, task]),
    );
    // 2、按原分页顺序返回任务，统一校验安全展示契约。
    return webDiagnosticsSchema.parse({
      tasks: taskPageResult.items
        .map((entry) => details.get(entry.taskId) ?? null)
        .filter((task): task is WebTask => task !== null)
        .map((task) => this.#withExecution(task)),
      taskPagination,
      agentRuns: agentPageResult.items,
      agentPagination,
    });
  }

  /** 执行应用组件对外暴露的操作。 */
  public getTask(id: string): WebTask | null {
    const task = this.#repository.getTaskDetails([parseId(id, 'Task')], 'detail')[0];
    return task ? this.#withExecution(task) : null;
  }

  /** 只有 Web 展示读取地址。按页合并同一账号的查询，不影响执行、重试与日志。 */
  public async withMailboxAddresses(tasks: WebTask[]): Promise<WebTask[]> {
    const ids = tasks.filter((task) => task.taskType === 'mailbox.sync@v1').map((task) => task.id);
    if (!ids.length) return tasks;
    const keys = this.#repository.taskMailboxKeys(ids);
    const addresses = await this.#mailboxes.displayAddresses(new Set(keys.values()));
    return tasks.map((task) => {
      const key = keys.get(task.id);
      const mailboxAddress = key && addresses.get(key);
      return mailboxAddress ? { ...task, mailboxAddress } : task;
    });
  }

  /** 真实任务按 Handler 判断独立执行能力；外部流程链接只负责导航。 */
  #withExecution(task: WebTask): WebTask {
    return {
      ...task,
      queueManaged: this.#tasks.hasHandler(task.taskType),
      managementHref:
        task.taskType === 'interview.experience-research' ? `/interview/research/${task.id}` : null,
    };
  }
  /** 执行应用组件对外暴露的操作。 */
  public getAgentRun(id: string): WebAgentRunDetail | null {
    const run = this.#repository.getAgentRun(id);
    return run ? webAgentRunDetailSchema.parse(run) : null;
  }

  /** 执行应用组件对外暴露的操作。 */
  public mutate(input: WebTaskMutation): WebTaskMutationResult {
    const mutation = webTaskMutationSchema.parse(input);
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
