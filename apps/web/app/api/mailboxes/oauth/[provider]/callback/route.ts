import { MailConnectorError } from '@jobhunter/recruitment/mail-contracts';
import { exchangeOAuthCode, fetchOAuthMailboxAddress } from '@jobhunter/recruitment/mail-oauth';
import { getWebContainer } from '../../../../../../src/server/container.js';
import { takeGmailImport } from '../../../../../../src/server/gmail-import.js';
import {
  clearMailOAuthCookie,
  mailOAuthRedirectUri,
  verifyMailOAuthAttempt,
  type MailOAuthProvider,
} from '../../../../../../src/server/mail-oauth-cookie.js';

/** 完成 OAuth code exchange，把令牌写入加密凭据文件并创建脱敏邮箱配置。 */
export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly provider: string }> },
): Promise<Response> {
  const requestUrl = new URL(request.url);
  const secure = requestUrl.protocol === 'https:';
  const { provider: rawProvider } = await context.params;
  const provider = parseProvider(rawProvider);
  if (!provider) return redirectToSettings(secure, 'mailboxError', 'unsupported_provider');
  const state = requestUrl.searchParams.get('state');
  const code = requestUrl.searchParams.get('code');
  const codeVerifier = state && verifyMailOAuthAttempt(request, provider, state);
  const imported = provider === 'gmail' && codeVerifier ? takeGmailImport(codeVerifier) : undefined;
  if (requestUrl.searchParams.has('error')) {
    return redirectToSettings(secure, 'mailboxError', 'authorization_cancelled');
  }
  if (!state || !code) return redirectToSettings(secure, 'mailboxError', 'invalid_callback');
  if (!codeVerifier) return redirectToSettings(secure, 'mailboxError', 'invalid_state');

  let stage = 'configuration';
  try {
    const container = await getWebContainer();
    // 1、在事务外交换令牌并读取邮箱身份；2、令牌立即进入凭据库；3、只保存脱敏地址和凭据引用。
    const config =
      provider === 'gmail'
        ? (imported ?? (await container.mailOAuth.gmail.read()))
        : container.mailOAuth.microsoftGraph;
    if (!config) throw new Error('Mail OAuth is not configured.');
    stage = 'token_exchange';
    const tokens = await exchangeOAuthCode(
      provider,
      { ...config, redirectUri: mailOAuthRedirectUri(request, config.redirectUri) },
      code,
      provider === 'microsoft-graph' ? container.mailOAuth.microsoftGraph?.tenant : undefined,
      codeVerifier,
    );
    stage = 'mailbox_identity';
    const address = await fetchOAuthMailboxAddress(provider, tokens.accessToken);
    stage = 'credential_storage';
    // Google 已确认客户端和邮箱身份。取消授权、密钥错误或未启用 Gmail API 时不保存。
    if (imported) await container.mailOAuth.gmail.saveVerified(imported);
    await container.services.mailboxes.createOAuth({
      providerKey: provider,
      address,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: tokens.expiresAt,
      scope: tokens.scope,
      tokenType: tokens.tokenType,
      folders: [provider === 'gmail' ? 'INBOX' : 'inbox'],
      initialLookbackDays: 30,
    });
    return redirectToSettings(secure, 'mailboxConnected', provider);
  } catch (error) {
    // 仅记录固定阶段和分类，避免授权码、邮箱地址或令牌进入日志。
    const category = error instanceof MailConnectorError ? error.category : 'oauth_failed';
    process.stderr.write(`Mail OAuth callback failed: ${provider} ${stage} ${category}\n`);
    return redirectToSettings(
      secure,
      'mailboxError',
      category === 'network_temporary' ? category : 'oauth_failed',
    );
  }
}

/** 返回设置页并清除一次性 OAuth Cookie，查询参数只使用固定内部状态码。 */
function redirectToSettings(
  secure: boolean,
  key: 'mailboxConnected' | 'mailboxError',
  value: string,
): Response {
  // 相对地址让浏览器保留回调主机，避免下一次连接意外切换到 localhost。
  const query = new URLSearchParams({ [key]: value });
  return new Response(null, {
    status: 303,
    headers: {
      Location: `/settings?${query}`,
      'Set-Cookie': clearMailOAuthCookie(secure),
    },
  });
}

/** 将回调路由限制为两种 OAuth provider。 */
function parseProvider(value: string): MailOAuthProvider | null {
  return value === 'gmail' || value === 'microsoft-graph' ? value : null;
}
