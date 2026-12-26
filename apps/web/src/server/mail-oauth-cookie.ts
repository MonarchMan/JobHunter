import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export type MailOAuthProvider = 'gmail' | 'microsoft-graph';

const cookieName = 'jobhunter_mail_oauth';
export const mailOAuthAttemptSeconds = 600;

/** Next.js 可能把 request.url 中的回环 IP 改写为 localhost。仅在配置的同端口回环地址间匹配浏览器 Host，避免跨主机丢失授权 Cookie。 */
export function mailOAuthRedirectUri(request: Request, configured: string): string {
  const url = new URL(configured);
  if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return configured;
  const host = request.headers.get('host')?.toLowerCase();
  for (const hostname of ['localhost', '127.0.0.1']) {
    url.hostname = hostname;
    if (url.host === host) return url.href;
  }
  return configured;
}

/** 创建一次性 OAuth state、PKCE verifier 和对应的 HttpOnly Cookie。 */
export function createMailOAuthAttempt(
  provider: MailOAuthProvider,
  secure: boolean,
): {
  readonly state: string;
  readonly codeVerifier: string;
  readonly codeChallenge: string;
  readonly cookie: string;
} {
  const state = randomBytes(32).toString('base64url');
  const codeVerifier = randomBytes(48).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
  const value = `${provider}.${state}.${codeVerifier}`;
  return {
    state,
    codeVerifier,
    codeChallenge,
    cookie: `${cookieName}=${value}; Path=/api/mailboxes/oauth; HttpOnly; SameSite=Lax; Max-Age=${String(mailOAuthAttemptSeconds)}${secure ? '; Secure' : ''}`,
  };
}

/** 校验回调 state 并取回 PKCE verifier；失败时不暴露 Cookie 内容。 */
export function verifyMailOAuthAttempt(
  request: Request,
  provider: MailOAuthProvider,
  state: string,
): string | null {
  const raw = readCookie(request.headers.get('cookie'), cookieName);
  if (!raw) return null;
  const [storedProvider, storedState, codeVerifier] = raw.split('.');
  if (storedProvider !== provider || !storedState || !codeVerifier) return null;
  const actual = Buffer.from(state);
  const expected = Buffer.from(storedState);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  return codeVerifier;
}

/** 清除 OAuth 尝试 Cookie，避免授权码回调被重复消费。 */
export function clearMailOAuthCookie(secure: boolean): string {
  return `${cookieName}=; Path=/api/mailboxes/oauth; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}

/** 从 Cookie 请求头读取单个值，不接受重复键的后续覆盖。 */
function readCookie(header: string | null, name: string): string | null {
  for (const item of header?.split(';') ?? []) {
    const separator = item.indexOf('=');
    if (separator < 0) continue;
    if (item.slice(0, separator).trim() === name) return item.slice(separator + 1).trim();
  }
  return null;
}
