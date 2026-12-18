import {
  webTaskOrderSchema,
  type WebDiagnostics,
  type WebTaskOrder,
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
export function readDiagnostics(
  services: Awaited<ReturnType<typeof getWebContainer>>['services'],
  parameters: SearchParameterSource,
): {
  diagnostics: WebDiagnostics;
  range: string;
  status: string | undefined;
  taskType: string | undefined;
  taskQuery: string;
  taskOrder: WebTaskOrder | undefined;
} {
  const status = firstSearchParameter(parameters, 'status');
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
    ...(status === 'warning' ||
    status === 'pending' ||
    status === 'running' ||
    status === 'failed' ||
    status === 'succeeded' ||
    status === 'cancelled'
      ? { status }
      : {}),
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
  return { diagnostics, range, status, taskType, taskQuery, taskOrder };
}
