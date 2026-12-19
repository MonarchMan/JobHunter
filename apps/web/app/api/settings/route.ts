import { webSettingsMutationSchema, webSettingsSchema } from '@jobhunter/recruitment/contracts/web';
import { ZodError } from 'zod';
import { AnalysisModelRequiredError } from '@jobhunter/recruitment/settings';
import { getWebContainer, getWebMutationContainer } from '../../../src/server/container.js';
import {
  badRequestResponse,
  dataResponse,
  errorResponse,
  forbiddenResponse,
} from '../../../src/server/http.js';
import { verifyMutationRequest } from '../../../src/server/csrf.js';

/** 读取工作流偏好；开发预热只加载路由，不初始化设置和调度服务。 */
export async function GET(request: Request): Promise<Response> {
  if (
    process.env.NODE_ENV === 'development' &&
    new URL(request.url).searchParams.get('warmup') === '1'
  ) {
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  }
  try {
    const container = await getWebContainer();
    return dataResponse(webSettingsSchema.parse(container.services.settings.get()));
  } catch (error) {
    return errorResponse(error, request);
  }
}

/** 处理 Web API 的 PATCH 请求，校验输入并更新资源。 */
export async function PATCH(request: Request): Promise<Response> {
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  try {
    const body = (await request.json()) as unknown;
    const mutation = webSettingsMutationSchema.parse(body);
    const container = await getWebMutationContainer();
    const settings = container.services.settings.update(mutation);
    container.services.sourceSchedules.reconcile();
    return dataResponse(webSettingsSchema.parse(settings));
  } catch (error) {
    if (error instanceof AnalysisModelRequiredError) return badRequestResponse(error.message);
    if (error instanceof ZodError || error instanceof TypeError) {
      return badRequestResponse('系统设置无效。');
    }
    return errorResponse(error, request);
  }
}
