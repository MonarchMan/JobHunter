import type { AiSession, AiProject } from '@jobhunter/user/ports/ai-sessions';
import { mutationHeaders } from '../../src/client/csrf.js';
export type { AiSession, AiProject };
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
