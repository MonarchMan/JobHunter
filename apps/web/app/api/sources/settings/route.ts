import { webSourceSettingsMutationSchema } from '@jobhunter/recruitment/contracts/web';
import { getWebMutationContainer } from '../../../../src/server/container.js';
import { verifyMutationRequest } from '../../../../src/server/csrf.js';
import {
  badRequestResponse,
  dataResponse,
  errorResponse,
  forbiddenResponse,
} from '../../../../src/server/http.js';

/** 同一公司的所有草稿一次交给来源服务，禁止逐个请求造成部分保存。 */
export async function PATCH(request: Request): Promise<Response> {
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  try {
    const changes = webSourceSettingsMutationSchema.safeParse(await request.json());
    if (!changes.success) return badRequestResponse('请检查渠道、同步计划和采集参数。');
    const { services } = await getWebMutationContainer();
    services.webSources.saveSettings(changes.data);
    return dataResponse({ saved: true });
  } catch (error) {
    if (error instanceof SyntaxError) return badRequestResponse('渠道设置格式无效。');
    if (error instanceof TypeError) return badRequestResponse(error.message);
    return errorResponse(error, request);
  }
}
