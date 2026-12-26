import { parseGmailClientDownload } from '@jobhunter/recruitment/mail-config';
import type { OAuthClientConfig } from '@jobhunter/recruitment/mail-oauth';
import { mailOAuthAttemptSeconds } from './mail-oauth-cookie.js';

/** 凭据仅在本次授权期间可用，回调后连同过期定时器一起释放。 */
interface PendingImport {
  readonly client: OAuthClientConfig;
  readonly expiry: NodeJS.Timeout;
}

// Next 的开始和回调路由可分属不同模块实例。只在本机服务进程内按一次性 PKCE 标识暂存。
const runtime = globalThis as typeof globalThis & {
  __jobhunterGmailImports?: Map<string, PendingImport>;
};
const pending = (runtime.__jobhunterGmailImports ??= new Map<string, PendingImport>());
const maxBytes = 32 * 1024;

/** 只接收原始 JSON。按实际字节设限，解析异常可能带有文件片段，禁止向外传递。 */
export async function prepareGmailImport(
  request: Request,
  redirectUri: string,
  verifier: string,
): Promise<ReturnType<typeof parseGmailClientDownload>> {
  const reader = request.body?.getReader();
  if (!reader) return { error: '请选择 Google 客户端 JSON 文件。' };
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  let input: unknown;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        return { error: 'JSON 文件不能超过 32 KB。' };
      }
      chunks.push(value);
    }
    input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return { error: '无法解析 JSON，请选择 Google 下载的客户端文件。' };
  }
  const client = parseGmailClientDownload(input, redirectUri);
  if ('error' in client) return client;
  // 用户直接关闭弹窗时没有回调，按授权 Cookie 的有效期和本机并发上限清理。
  const oldest = pending.keys().next().value;
  if (pending.size >= 8 && oldest) takeGmailImport(oldest);
  const expiry = setTimeout(() => pending.delete(verifier), mailOAuthAttemptSeconds * 1000).unref();
  pending.set(verifier, { client, expiry });
  return client;
}

/** 仅在回调通过 state 校验后消费一次，用户拒绝授权也会立即释放。 */
export function takeGmailImport(verifier: string): OAuthClientConfig | undefined {
  const entry = pending.get(verifier);
  if (!entry) return undefined;
  clearTimeout(entry.expiry);
  pending.delete(verifier);
  return entry.client;
}
