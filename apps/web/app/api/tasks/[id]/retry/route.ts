import { webTaskMutationSchema } from '@jobhunter/recruitment/contracts/web';
import { z, ZodError } from 'zod';
import {
  badRequestResponse,
  dataResponse,
  errorResponse,
  forbiddenResponse,
  notFoundResponse,
} from '../../../../../src/server/http.js';
import { getWebMutationContainer } from '../../../../../src/server/container.js';
import { verifyMutationRequest } from '../../../../../src/server/csrf.js';

/** 模块数据结构或契约。 */
interface RouteContext {
  readonly params: Promise<{ readonly id: string }>;
}

/** 处理 Web API 的 POST 请求，校验输入并提交业务操作。 */
export async function POST(request: Request, context: RouteContext): Promise<Response> {
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  try {
    const { id } = await context.params;
    const body = z
      .object({
        idempotencyToken: z.string(),
        targetKind: z.enum(['task', 'source_job_detail_batch']).default('task'),
      })
      .strict()
      .parse(await request.json());
    const mutation = webTaskMutationSchema.parse({
      kind: body.targetKind === 'source_job_detail_batch' ? 'retry_batch' : 'retry',
      taskId: id,
      idempotencyToken: body.idempotencyToken,
    });
    const container = await getWebMutationContainer();
    const result = container.services.diagnostics.mutate(mutation);
    if (result.kind === 'not_found') return notFoundResponse('任务不存在。');
    return dataResponse(result, { status: 202 });
  } catch (error) {
    if (error instanceof ZodError || error instanceof TypeError)
      return badRequestResponse('重试参数无效，或任务当前无法重试，请刷新后再试。');
    return errorResponse(error, request);
  }
}
