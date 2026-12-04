import {
  extensionMutationSchema,
  extensionStatesSchema,
} from '@jobhunter/recruitment/contracts/extensions';
import { getWebQueries } from '../../../src/server/web-queries.js';
import { verifyMutationRequest } from '../../../src/server/csrf.js';
import {
  badRequestResponse,
  dataResponse,
  errorResponse,
  forbiddenResponse,
} from '../../../src/server/http.js';

/** 页面仅刷新持久启用状态，不调用插件或访问官网。 */
export async function GET(request: Request): Promise<Response> {
  try {
    const { extensions } = await getWebQueries();
    return dataResponse(extensionStatesSchema.parse(extensions.list()), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return errorResponse(error, request);
  }
}

/** 单次同源写操作只影响指定扩展，重复提交相同值可以安全重试。 */
export async function PATCH(request: Request): Promise<Response> {
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  try {
    const input = extensionMutationSchema.safeParse(await request.json());
    if (!input.success) return badRequestResponse('扩展设置无效。');
    const { getWebMutationContainer } = await import('../../../src/server/container.js');
    const { extensions } = (await getWebMutationContainer()).services;
    extensions.set(input.data.id, input.data.enabled);
    return dataResponse(extensionStatesSchema.parse(extensions.list()));
  } catch (error) {
    if (
      error instanceof SyntaxError ||
      (error instanceof TypeError && error.message === '扩展不存在。')
    )
      return badRequestResponse('扩展设置无效。');
    return errorResponse(error, request);
  }
}
