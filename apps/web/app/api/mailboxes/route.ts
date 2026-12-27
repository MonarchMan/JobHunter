import {
  imapMailboxCreateSchema,
  MailboxSettingsError,
} from '@jobhunter/recruitment/mail-application';
import { ZodError } from 'zod';
import { getWebContainer, getWebMutationContainer } from '../../../src/server/container.js';
import {
  badRequestResponse,
  dataResponse,
  errorResponse,
  forbiddenResponse,
} from '../../../src/server/http.js';
import { verifyMutationRequest } from '../../../src/server/csrf.js';

/** 列表和创建结果包含本机可见的邮箱地址，禁止缓存；授权码仅通过独立接口回显。 */
export async function GET(request: Request): Promise<Response> {
  try {
    const snapshot = await (await getWebContainer()).services.mailboxes.snapshot();
    return dataResponse(snapshot, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorResponse(error, request);
  }
}

/** 创建 IMAP/QQ 邮箱；授权码只在服务端短暂传递到加密凭据文件。 */
export async function POST(request: Request): Promise<Response> {
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  try {
    const input = imapMailboxCreateSchema.parse(await request.json());
    const mailbox = await (await getWebMutationContainer()).services.mailboxes.createImap(input);
    return dataResponse(mailbox, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof ZodError || error instanceof MailboxSettingsError) {
      return badRequestResponse('邮箱配置无效，请检查地址、授权码和 IMAP 参数。');
    }
    return errorResponse(error, request);
  }
}
