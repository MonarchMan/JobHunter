/** 服务端签发的双提交令牌。 */
interface CsrfEnvelope {
  readonly data?: { readonly token?: string };
}

let pendingToken: Promise<string> | undefined;

/** 每次签发会覆盖同源 Cookie，响应中的令牌只供本轮请求使用。 */
async function issueToken(): Promise<string> {
  const response = await fetch('/api/csrf', { method: 'GET', cache: 'no-store' });
  const body = (await response.json()) as CsrfEnvelope;
  if (!response.ok || !body.data?.token) throw new Error('无法建立安全操作会话。');
  return body.data.token;
}

/** 同页并发操作共享正在签发的令牌；成功、失败后都不保留，后续操作重新申请。 */
export async function mutationHeaders(json = true): Promise<Record<string, string>> {
  pendingToken ??= issueToken().finally(() => {
    pendingToken = undefined;
  });
  const token = await pendingToken;
  return {
    ...(json ? { 'content-type': 'application/json' } : {}),
    'x-jobhunter-csrf': token,
  };
}
