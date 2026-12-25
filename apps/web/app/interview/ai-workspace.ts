import type { AiSession, AiProject } from '@jobhunter/user/ports/ai-sessions';
import type { ConversationDetail } from '../../src/server/ai-session-http.js';
import { mutationHeaders } from '../../src/client/csrf.js';
export type { AiSession, AiProject, ConversationDetail };
/** 选择器只需要稳定标识和名称。 */
export interface Roles {
  defaultId: string;
  items: { id: string; name: string }[];
}
/** 草稿首次发送后保留组件键，在途请求不会因会话 ID 变化而中断。 */
export interface Thread {
  key: string;
  /** 仅在切换时记录来源，草稿首次写入不恢复已卸载的列表。 */
  previousKey?: string | undefined;
  session: AiSession | null;
  project: string;
  busy?: boolean;
  keep?: boolean;
  result?: string;
}
export const endpoint = '/api/ai/sessions';
/** 只交接一次点击触发的读取，组件接管后沿用自己的轮询和中止机制。 */
export interface SessionRead {
  controller: AbortController;
  response: Promise<ConversationDetail>;
}

/** 选中时即开始读取和解码，视图挂载后再核对请求归属。 */
export async function readDetail(url: string, signal?: AbortSignal): Promise<ConversationDetail> {
  const response = await fetch(url, { signal: signal ?? null });
  const body = (await response.json()) as { data: ConversationDetail; error?: { message: string } };
  if (!response.ok) throw new Error(body.error?.message ?? '读取会话失败。');
  return body.data;
}

/** 初次打开只取最近一页，不预取未选中的正文。 */
export function readLatest(id: string, signal: AbortSignal): Promise<ConversationDetail> {
  return readDetail(endpoint + '?detail=' + encodeURIComponent(id) + '&view=thread', signal);
}

/** 统一携带本地请求保护，错误只显示服务端的安全文案。 */
export const mutate = async (url: string, method: string, value: unknown): Promise<unknown> => {
  const response = await fetch(url, {
    method,
    headers: await mutationHeaders(),
    body: JSON.stringify(value),
  });
  const body = (await response.json()) as { data: unknown; error?: { message: string } };
  if (!response.ok) throw new Error(body.error?.message ?? '操作失败。');
  return body.data;
};
