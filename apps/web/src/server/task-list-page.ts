import {
  webTaskOrderSchema,
  webTaskFilterStatusSchema,
  type WebDiagnostics,
  type WebTaskOrder,
  type WebTaskFilterStatus,
} from '@jobhunter/recruitment/contracts/web';
import type { getWebContainer } from './container.js';
import { isTaskGroup, taskSearchMaxLength } from '@jobhunter/recruitment/contracts/presentation';
import { firstSearchParameter, listPageSize, type SearchParameterSource } from './job-query.js';
import { taskTimeRange } from './task-time-range.js';
function positivePage(source: SearchParameterSource, name: string): number {
  const value = Number(firstSearchParameter(source, name) ?? '1');
  return Number.isSafeInteger(value) && value > 0 ? value : 1;
}

/** 诊断接口未指定条数时沿用服务默认值。页面显式带上两个表各自的条数。 */
export async function readDiagnostics(
  services: Awaited<ReturnType<typeof getWebContainer>>['services'],
  parameters: SearchParameterSource,
): Promise<{
  diagnostics: WebDiagnostics;
  range: string;
  statuses: readonly WebTaskFilterStatus[];
  taskType: string | undefined;
  taskQuery: string;
  taskOrder: WebTaskOrder | undefined;
}> {
  const rawStatuses = parameters.status;
  const requested = new Set(
    (typeof rawStatuses === 'string' ? [rawStatuses] : (rawStatuses ?? [])).flatMap((value) =>
      value.split(',').map((item) => item.trim()),
    ),
  );
  // 上一次工作台链接使用过联合状态；旧地址直接恢复为两个独立选项。
  if (requested.has('attention')) {
    requested.add('failed');
    requested.add('warning');
  }
  const statuses = webTaskFilterStatusSchema.options.filter((status) => requested.has(status));
  const taskType = firstSearchParameter(parameters, 'type');
  const taskQuery =
    firstSearchParameter(parameters, 'q')?.trim().slice(0, taskSearchMaxLength) ?? '';
  const taskPage = positivePage(parameters, 'taskPage');
  const agentPage = positivePage(parameters, 'agentPage');
  const taskOrder = webTaskOrderSchema.safeParse({
    field: firstSearchParameter(parameters, 'taskSort'),
    direction: firstSearchParameter(parameters, 'taskDirection'),
  }).data;

  const { range, ...timeFilter } = taskTimeRange(firstSearchParameter(parameters, 'range'));
  const diagnostics = services.diagnostics.list({
    ...timeFilter,
    ...(statuses.length ? { statuses } : {}),
    ...(taskType ? (isTaskGroup(taskType) ? { taskGroup: taskType } : { taskType }) : {}),
    ...(taskQuery ? { taskQuery } : {}),
    ...(taskOrder ? { taskOrder } : {}),
    taskPage,
    agentPage,

    ...(parameters.taskPageSize ? { taskPageSize: listPageSize(parameters, 'taskPageSize') } : {}),
    ...(parameters.agentPageSize
      ? { agentPageSize: listPageSize(parameters, 'agentPageSize') }
      : {}),
  });
  const tasks = await services.diagnostics.withMailboxAddresses(diagnostics.tasks);
  return {
    diagnostics: { ...diagnostics, tasks },
    range,
    statuses,
    taskType,
    taskQuery,
    taskOrder,
  };
}
