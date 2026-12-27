import { MailboxSettingsError } from '@jobhunter/recruitment/mail-application';
import { getWebContainer } from '../../../../../src/server/container.js';
import { verifyMutationRequest } from '../../../../../src/server/csrf.js';
import {
  dataResponse,
  errorResponse,
  forbiddenResponse,
  notFoundResponse,
} from '../../../../../src/server/http.js';

/** 列目录会使用本机凭据访问供应商并可能续期令牌，仅允许同源设置页发起。 */
export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly mailboxKey: string }> },
): Promise<Response> {
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  try {
    const { mailboxKey } = await context.params;
    // 只查询目录，无需发布同步任务，也不能因此启动用户已停止的任务宿主。
    const { mailboxes } = (await getWebContainer()).services;
    const folders = await mailboxes.listFolders(mailboxKey, request.signal);
    return dataResponse({ folders }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    if (error instanceof MailboxSettingsError) {
      if (error.code === 'not_found') return notFoundResponse(error.message);
      if (error.code === 'folders_unavailable') return errorResponse(error, request, error.message);
    }
    return errorResponse(error, request);
  }
}
