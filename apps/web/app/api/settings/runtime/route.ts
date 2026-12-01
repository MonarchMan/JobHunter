import { z } from 'zod';
import {
  saveEditableSettings,
  SettingsEditError,
} from '@jobhunter/common/config/editable-settings';
import { parseId } from '@jobhunter/common/domain';
import { platformRetentionResultSchema } from '@jobhunter/recruitment/platform-application/platform-retention';
import { getWebContainer, getWebMutationContainer } from '../../../../src/server/container.js';
import { verifyMutationRequest } from '../../../../src/server/csrf.js';
import {
  badRequestResponse,
  conflictResponse,
  dataResponse,
  errorResponse,
  forbiddenResponse,
  notFoundResponse,
} from '../../../../src/server/http.js';
import {
  detectDebugFile,
  runtimeSettingsInput,
  testSavedModel,
} from '../../../../src/server/settings-runtime.js';

const operation = z.discriminatedUnion('action', [
  z.object({ action: z.literal('browser'), browser: z.enum(['auto', 'chrome', 'edge']) }).strict(),
  z.object({ action: z.literal('model') }).strict(),
  z.object({ action: z.enum(['create', 'verify', 'disable']), requestId: z.uuid() }).strict(),
  z
    .object({
      action: z.literal('preview'),
      days: z.number().int().min(1).max(3650),
      requestId: z.uuid(),
    })
    .strict(),
  z.object({ action: z.literal('enable'), token: z.uuid(), requestId: z.uuid() }).strict(),
]);

/** 只投影此页面发布的维护任务；模型密钥及任意任务载荷均不能通过此处读取。 */
export async function GET(request: Request): Promise<Response> {
  const id = z.uuid().safeParse(new URL(request.url).searchParams.get('task'));
  if (!id.success) return badRequestResponse();
  try {
    const task = (await getWebContainer()).services.tasks.get(parseId(id.data, 'Task'));
    if (
      !task ||
      !['platform.retention', 'maintenance.backup'].includes(task.taskType) ||
      !task.idempotencyKey.startsWith('settings:')
    )
      return notFoundResponse();
    const result =
      task.status !== 'succeeded'
        ? null
        : task.taskType === 'platform.retention'
          ? platformRetentionResultSchema.parse(task.result)
          : z.object({ createdAt: z.string() }).parse(task.result);
    return dataResponse(
      { status: task.status, result },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return errorResponse(error, request);
  }
}

/** 只接受分组白名单，解析错误与模型错误不回显输入。 */
export async function PATCH(request: Request): Promise<Response> {
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  try {
    return dataResponse(saveEditableSettings(runtimeSettingsInput(), await request.json()));
  } catch (error) {
    if (error instanceof SettingsEditError) return badRequestResponse(error.message);
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return badRequestResponse('运行设置无效。');
    return errorResponse(error, request);
  }
}

/** 显式检测使用已保存的模型；有持久副作用的维护交给现有任务宿主。 */
export async function POST(request: Request): Promise<Response> {
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  try {
    const op = operation.parse(await request.json());
    if (op.action === 'browser') return dataResponse({ detected: detectDebugFile(op.browser) });
    if (op.action === 'model') {
      await testSavedModel(request.signal);
      return dataResponse({ connected: true });
    }
    const { services } = await getWebMutationContainer();
    const backup = op.action === 'create' || op.action === 'verify';
    const payload =
      op.action === 'preview'
        ? {
            action: 'preview',
            policy: {
              retentionDays: op.days,
              intervalHours: services.platformActivity.retentionSummary().policy.intervalHours,
            },
          }
        : op.action === 'enable'
          ? { action: 'enable', confirmationToken: op.token }
          : { action: op.action };
    const task = services.tasks.enqueue({
      taskType: backup ? 'maintenance.backup' : 'platform.retention',
      payload,
      idempotencyKey: 'settings:' + op.action + ':' + op.requestId,
    });
    if (task.kind === 'concurrency_conflict')
      return conflictResponse('MAINTENANCE_BUSY', '同类维护任务正在执行，请稍后再试。', {});
    return dataResponse({ taskId: task.task.id }, { status: 202 });
  } catch (error) {
    if (error instanceof SettingsEditError) return badRequestResponse(error.message);
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return badRequestResponse('设置操作无效。');
    return errorResponse(error, request);
  }
}
