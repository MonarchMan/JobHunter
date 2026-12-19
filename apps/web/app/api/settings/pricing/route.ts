import { ZodError } from 'zod';
import { getWebContainer } from '../../../../src/server/container.js';
import { verifyMutationRequest } from '../../../../src/server/csrf.js';
import {
  dataResponse,
  forbiddenResponse,
  badRequestResponse,
  errorResponse,
} from '../../../../src/server/http.js';

/** 定价配置独立于用量筛选，首次打开面板才加载。 */
export async function GET(request: Request): Promise<Response> {
  try {
    return dataResponse((await getWebContainer()).pricing.list());
  } catch (error) {
    return errorResponse(error, request);
  }
}
/** 只写当前模型的覆盖，保存不启动调度器。 */
export async function PATCH(request: Request): Promise<Response> {
  return updatePricing(request, 'save');
}
/** 删除单条报价，保留相同模型在其他网关或币种的定价。 */
export async function DELETE(request: Request): Promise<Response> {
  return updatePricing(request, 'remove');
}
async function updatePricing(request: Request, action: 'save' | 'remove'): Promise<Response> {
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  try {
    const settings = (await getWebContainer()).pricing;
    settings[action](await request.json());
    return dataResponse(settings.list());
  } catch (error) {
    if (error instanceof ZodError || error instanceof SyntaxError)
      return badRequestResponse('定价配置无效。');
    return errorResponse(error, request);
  }
}
