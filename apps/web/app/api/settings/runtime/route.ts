import { z } from 'zod';
import {
  modelSettingsFields,
  saveEditableSettings,
  SettingsEditError,
} from '@jobhunter/common/config/editable-settings';
import { parseId } from '@jobhunter/common/domain';
import { platformRetentionResultSchema } from '@jobhunter/recruitment/platform-application/platform-retention';
import {
  cleanupPolicySchema,
  cleanupTaskOutputSchema,
} from '@jobhunter/common/operations/cleanup-handler';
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
  testModelConnection,
} from '../../../../src/server/settings-runtime.js';

const operation = z.discriminatedUnion('action', [
  z.object({ action: z.literal('browser'), browser: z.enum(['auto', 'chrome', 'edge']) }).strict(),
  modelSettingsFields.extend({ action: z.literal('model') }),
  z.object({ action: z.enum(['create', 'verify', 'disable']), requestId: z.uuid() }).strict(),
  z
    .object({
      action: z.literal('preview'),
      days: z.number().int().min(1).max(3650),
      requestId: z.uuid(),
    })
    .strict(),
  z.object({ action: z.literal('enable'), token: z.uuid(), requestId: z.uuid() }).strict(),
  z
    .object({
      action: z.literal('cleanupPreview'),
      policy: cleanupPolicySchema,
      requestId: z.uuid(),
    })
    .strict(),
  z
    .object({
      action: z.literal('cleanupConfirm'),
      confirmationToken: z.string().min(1),
      requestId: z.uuid(),
    })
    .strict(),
]);

/** 只投影此页面发布的维护任务；模型密钥及任意任务载荷均不能通过此处读取。 */
export async function GET(request: Request): Promise<Response> {
  const id = z.uuid().safeParse(new URL(request.url).searchParams.get('task'));
  if (!id.success) return badRequestResponse();
  try {
    const task = (await getWebContainer()).services.tasks.get(parseId(id.data, 'Task'));
    if (
      !task ||
      !['platform.retention', 'maintenance.backup', 'maintenance.cleanup'].includes(
        task.taskType,
      ) ||
      !task.idempotencyKey.startsWith('settings:')
    )
      return notFoundResponse();
    const result =
      task.status !== 'succeeded'
        ? null
        : task.taskType === 'platform.retention'
          ? platformRetentionResultSchema.parse(task.result)
          : task.taskType === 'maintenance.cleanup'
            ? (() => {
                const cleanup = cleanupTaskOutputSchema.parse(task.result);
                if (!('kind' in cleanup)) return cleanup;
                const { candidates: _candidates, ...preview } = cleanup;
                void _candidates;
                return preview;
              })()
            : z
                .object({ createdAt: z.string(), directory: z.string().optional() })
                .parse(task.result);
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
    const input: unknown = await request.json();
    const cleanup = z
      .object({ group: z.literal('cleanupPolicy'), policy: cleanupPolicySchema })
      .strict();
    const cleanupChange = cleanup.safeParse(input);
    if (cleanupChange.success)
      return dataResponse(
        (await getWebContainer()).services.maintenance.updateCleanupPolicy(
          cleanupChange.data.policy,
        ),
      );
    return dataResponse(saveEditableSettings(runtimeSettingsInput(), input));
  } catch (error) {
    if (error instanceof SettingsEditError) return badRequestResponse(error.message);
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return badRequestResponse('运行设置无效。');
    return errorResponse(error, request);
  }
}

/** 模型检测使用当前表单值且不写入配置；维护变更交给现有任务宿主。 */
export async function POST(request: Request): Promise<Response> {
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  try {
    const op = operation.parse(await request.json());
    if (op.action === 'browser') return dataResponse({ detected: detectDebugFile(op.browser) });
    if (op.action === 'model') {
      await testModelConnection(op, request.signal);
      return dataResponse({ connected: true });
    }
    const { services } = await getWebMutationContainer();
    const backup = op.action === 'create' || op.action === 'verify';
    const cleanup = op.action === 'cleanupPreview' || op.action === 'cleanupConfirm';
    const payload =
      op.action === 'cleanupPreview'
        ? { action: 'preview', ...op.policy }
        : op.action === 'cleanupConfirm'
          ? { action: 'confirm', confirmationToken: op.confirmationToken }
          : op.action === 'preview'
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
      taskType: backup
        ? 'maintenance.backup'
        : cleanup
          ? 'maintenance.cleanup'
          : 'platform.retention',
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
