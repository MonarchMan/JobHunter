import { getWebContainer } from '../../../../src/server/container.js';
import { dataResponse, errorResponse, notFoundResponse } from '../../../../src/server/http.js';

/** 模块数据结构或契约。 */
interface RouteContext {
  readonly params: Promise<{ readonly id: string }>;
}

/** 处理 Web API 的 GET 请求，读取并返回对应资源。 */
export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const { id } = await context.params;
    const container = await getWebContainer();
    const task = container.services.diagnostics.getTask(id);
    if (!task) return notFoundResponse('任务不存在。');
    if (task.taskType === 'mailbox.sync@v1') {
      const [detail] = await container.services.diagnostics.withMailboxAddresses([task]);
      return dataResponse(detail, { headers: { 'Cache-Control': 'no-store' } });
    }
    // 由 Web 装配向业务所有者核对目标，历史任务可能引用已删除的资料或研究。
    const navigation = task.navigation;
    if (!navigation) return dataResponse(task);
    const profileId =
      navigation.profileId &&
      container.services.webProfiles.list().some((profile) => profile.id === navigation.profileId)
        ? navigation.profileId
        : null;
    const researchId =
      navigation.researchId &&
      container.services.research
        .listRequests()
        .some(({ request }) => request.id === navigation.researchId)
        ? navigation.researchId
        : null;
    return dataResponse({
      ...task,
      managementHref: navigation.researchId && !researchId ? null : task.managementHref,
      navigation: { ...navigation, profileId, researchId },
    });
  } catch (error) {
    if (error instanceof TypeError) return notFoundResponse('任务不存在。');
    return errorResponse(error, request);
  }
}
