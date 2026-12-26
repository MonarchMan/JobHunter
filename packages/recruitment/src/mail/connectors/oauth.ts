import type { AppConfig } from '@jobhunter/common/config/index';
import { MailConnectorError } from '@jobhunter/recruitment/mail-contracts';
import { z } from 'zod';

/** OAuth 客户端配置；机密仅在服务端交换或刷新令牌时使用。 */
export interface OAuthClientConfig {
  readonly clientId: string;
  readonly clientSecret?: string;
  readonly redirectUri: string;
  readonly tenant?: string;
}

/** Web 回调与任务线程共用客户端身份，不把配置放进任务载荷。 */
export function mailOAuthClients(mail: AppConfig['mail']): {
  readonly gmail: OAuthClientConfig | null;
  readonly microsoftGraph: OAuthClientConfig | null;
} {
  const client = (provider: 'gmail' | 'microsoft-graph'): OAuthClientConfig | null => {
    const config = provider === 'gmail' ? mail.gmail : mail.microsoftGraph;
    if (!config.clientId.value) return null;
    return {
      clientId: config.clientId.value,
      ...(config.clientSecret.value ? { clientSecret: config.clientSecret.value.reveal() } : {}),
      ...(provider === 'microsoft-graph' ? { tenant: mail.microsoftGraph.tenant.value } : {}),
      redirectUri: `${mail.webBaseUrl.value}/api/mailboxes/oauth/${provider}/callback`,
    };
  };
  return { gmail: client('gmail'), microsoftGraph: client('microsoft-graph') };
}

/** 仅接受可用于 Bearer 请求的非空令牌，忽略供应商附带的其他身份信息。 */
const tokenSchema = z.object({
  access_token: z.string().min(1).max(16_384).regex(/^\S+$/),
  refresh_token: z.string().min(1).max(16_384).optional(),
  expires_in: z.number().int().positive().max(31_536_000).optional(),
  scope: z.string().max(4096).optional(),
  token_type: z
    .string()
    .regex(/^bearer$/i)
    .optional(),
});

/** 已交换的 OAuth 凭据；调用方应立即写入 CredentialVault。 */
export interface OAuthTokenSet {
  readonly accessToken: string;
  readonly refreshToken: string | null;
  readonly expiresAt: number | null;
  readonly scope: string;
  readonly tokenType: string;
}

/** OAuth 授权地址的 PKCE 参数，避免回调授权码被其他本机进程重放。 */
export interface OAuthAuthorizationSecurity {
  readonly codeChallenge: string;
}

/** 生成 Gmail 只读授权地址，state 必须由调用方随机生成并绑定本机会话。 */
export function buildGmailAuthorizationUrl(
  config: OAuthClientConfig,
  state: string,
  security?: OAuthAuthorizationSecurity,
): string {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('scope', 'https://www.googleapis.com/auth/gmail.readonly');
  url.searchParams.set('state', state);
  if (security) {
    url.searchParams.set('code_challenge', security.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
  }
  return url.toString();
}

/** 生成 Microsoft Graph 只读委托授权地址。 */
export function buildMicrosoftGraphAuthorizationUrl(
  config: OAuthClientConfig,
  state: string,
  tenant = 'common',
  security?: OAuthAuthorizationSecurity,
): string {
  const url = new URL(
    `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/authorize`,
  );
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('response_mode', 'query');
  // 回调通过 /me 确认登录邮箱，需要独立于邮件读取的 User.Read 权限。
  url.searchParams.set('scope', 'openid offline_access User.Read Mail.Read');
  url.searchParams.set('state', state);
  if (security) {
    url.searchParams.set('code_challenge', security.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
  }
  return url.toString();
}

/** 只有请求未取得响应时报告网络错误，供应商返回的拒绝授权由调用方分类。 */
async function requestOAuth(
  fetchImpl: typeof fetch,
  endpoint: string,
  init: RequestInit,
): Promise<Response> {
  try {
    return await fetchImpl(endpoint, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
  } catch (cause) {
    throw new MailConnectorError('network_temporary', 'OAuth service unreachable.', { cause });
  }
}

/** 使用授权码交换 token；不记录响应正文，也不把 token 写入普通日志。 */
export async function exchangeOAuthCode(
  provider: 'gmail' | 'microsoft-graph',
  config: OAuthClientConfig,
  code: string,
  tenant = 'common',
  codeVerifier?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<OAuthTokenSet> {
  const body = new URLSearchParams({
    code,
    redirect_uri: config.redirectUri,
    grant_type: 'authorization_code',
  });
  if (codeVerifier) body.set('code_verifier', codeVerifier);
  return requestTokens(provider, config, body, tenant, fetchImpl);
}

/** 续期只需要客户端身份，已导入的凭据无需保存本机回调地址。 */
type OAuthClientIdentity = Omit<OAuthClientConfig, 'redirectUri'>;

/** 沿用授权时授予的权限，刷新时不再发送回调地址或请求额外 scope。 */
export function refreshOAuthToken(
  provider: 'gmail' | 'microsoft-graph',
  config: OAuthClientIdentity,
  refreshToken: string,
): Promise<OAuthTokenSet> {
  const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken });
  return requestTokens(provider, config, body, config.tenant ?? 'common', fetch);
}

/** 两种交换共用供应商端点与返回值校验；错误响应只读取标准错误码。 */
async function requestTokens(
  provider: 'gmail' | 'microsoft-graph',
  config: OAuthClientIdentity,
  body: URLSearchParams,
  tenant: string,
  fetchImpl: typeof fetch,
): Promise<OAuthTokenSet> {
  const endpoint =
    provider === 'gmail'
      ? 'https://oauth2.googleapis.com/token'
      : `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`;
  body.set('client_id', config.clientId);
  if (config.clientSecret) body.set('client_secret', config.clientSecret);
  const response = await requestOAuth(fetchImpl, endpoint, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });
  if (response.status === 429)
    throw new MailConnectorError('rate_limited', 'OAuth rate limit reached.');
  if (response.status >= 500)
    throw new MailConnectorError('upstream_5xx', 'OAuth service unavailable.');
  let raw: unknown;
  try {
    raw = await response.json();
  } catch (error) {
    throw new MailConnectorError(
      error instanceof SyntaxError ? 'parse_changed' : 'network_temporary',
      'OAuth response unavailable.',
    );
  }
  if (!response.ok) {
    const code = z.object({ error: z.string() }).safeParse(raw).data?.error;
    if (code === 'invalid_client' || code === 'unauthorized_client')
      throw new MailConnectorError('invalid_config', 'Invalid OAuth client.');
    if (code === 'temporarily_unavailable' || code === 'server_error')
      throw new MailConnectorError('network_temporary', 'OAuth service unavailable.');
    if (response.status === 401 || code === 'invalid_grant' || code === 'interaction_required')
      throw new MailConnectorError('authentication_required', 'Mailbox authorization is required.');
    throw new MailConnectorError('permission_denied', 'OAuth request denied.');
  }
  const payload = tokenSchema.safeParse(raw).data;
  if (!payload) throw new MailConnectorError('parse_changed', 'Invalid OAuth token response.');
  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token ?? null,
    expiresAt: payload.expires_in ? Date.now() + payload.expires_in * 1000 : null,
    scope: payload.scope ?? '',
    tokenType: payload.token_type ?? 'Bearer',
  };
}

/** 使用刚取得的访问令牌读取邮箱身份；响应只用于生成脱敏配置，不持久化原始资料。 */
export async function fetchOAuthMailboxAddress(
  provider: 'gmail' | 'microsoft-graph',
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const endpoint =
    provider === 'gmail'
      ? 'https://gmail.googleapis.com/gmail/v1/users/me/profile'
      : 'https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName';
  const response = await requestOAuth(fetchImpl, endpoint, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new MailConnectorError(
      response.status === 401
        ? 'authentication_required'
        : response.status === 403
          ? 'permission_denied'
          : response.status >= 500
            ? 'upstream_5xx'
            : 'parse_changed',
      'OAuth mailbox identity request failed.',
    );
  }
  const payload = (await response.json()) as Record<string, unknown>;
  const address =
    provider === 'gmail'
      ? payload.emailAddress
      : typeof payload.mail === 'string' && payload.mail.length > 0
        ? payload.mail
        : payload.userPrincipalName;
  if (typeof address !== 'string' || !/^.+@.+\..+$/.test(address)) {
    throw new MailConnectorError('parse_changed', 'OAuth provider returned no mailbox address.');
  }
  return address;
}
