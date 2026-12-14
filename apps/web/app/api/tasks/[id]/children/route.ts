import { z, ZodError } from 'zod';
import { getWebContainer } from '../../../../../src/server/container.js';
import {
  badRequestResponse,
  dataResponse,
  errorResponse,
  notFoundResponse,
} from '../../../../../src/server/http.js';

/** 按同步运行 ID 分页读取脱敏子任务，不允许把批次标识当成可执行任务。 */
export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> },
): Promise<Response> {
  try {
    const { id } = await context.params;
    const page = z.coerce
      .number()
      .int()
      .min(1)
      .max(1_000_000)
      .parse(new URL(request.url).searchParams.get('page') ?? 1);
    const container = await getWebContainer();
    const result = container.services.diagnostics.listTaskBatchChildren(id, page);
    return result ? dataResponse(result) : notFoundResponse('任务批次不存在。');
  } catch (error) {
    if (error instanceof ZodError) return badRequestResponse('子任务分页参数无效。');
    if (error instanceof TypeError) return notFoundResponse('任务批次不存在。');
    return errorResponse(error, request);
  }
}
