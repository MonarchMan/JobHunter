import { verifyMutationRequest } from '../../../../src/server/csrf.js';
import { dataResponse, forbiddenResponse, conflictResponse } from '../../../../src/server/http.js';
import { chooseProjectFolders } from '../../../../src/server/project-folders.js';
let picking = false;
/** 用户显式点击添加后才打开系统窗口，避免重复请求叠加多个窗口。 */
export async function POST(request: Request): Promise<Response> {
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  if (picking) return conflictResponse('PICKER_BUSY', '已有文件夹选择窗口打开。', {});
  picking = true;
  try {
    return dataResponse(await chooseProjectFolders(request.signal), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch {
    return Response.json(
      { error: { message: '无法打开文件夹选择器，请检查本机桌面环境。' } },
      { status: 503 },
    );
  } finally {
    picking = false;
  }
}
