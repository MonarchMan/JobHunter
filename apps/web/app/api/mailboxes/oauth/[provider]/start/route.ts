import {
  buildGmailAuthorizationUrl,
  buildMicrosoftGraphAuthorizationUrl,
} from '@jobhunter/recruitment/mail-oauth';
import { getWebMutationContainer } from '../../../../../../src/server/container.js';
import { verifyMutationRequest } from '../../../../../../src/server/csrf.js';
import { prepareGmailImport } from '../../../../../../src/server/gmail-import.js';
import {
  badRequestResponse,
  dataResponse,
  forbiddenResponse,
} from '../../../../../../src/server/http.js';
import {
  createMailOAuthAttempt,
  mailOAuthRedirectUri,
  type MailOAuthProvider,
} from '../../../../../../src/server/mail-oauth-cookie.js';

/** 创建 Gmail 或 Microsoft 只读 OAuth 授权尝试，并返回浏览器跳转地址。 */
export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly provider: string }> },
): Promise<Response> {
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  const { provider: rawProvider } = await context.params;
  const provider = parseProvider(rawProvider);
  if (!provider) return badRequestResponse('不支持的邮箱类型。');
  const container = await getWebMutationContainer();
  // 1、创建一次性 state 与 PKCE；2、生成最小只读权限地址；3、把 verifier 放入 HttpOnly Cookie。
  const attempt = createMailOAuthAttempt(provider, new URL(request.url).protocol === 'https:');
  let authorizationUrl: string;
  if (provider === 'gmail') {
    const gmail = container.mailOAuth.gmail;
    const redirectUri = mailOAuthRedirectUri(request, gmail.redirectUri);
    const configured = await gmail.read();
    if (configured && request.body && request.headers.get('content-length') !== '0') {
      return badRequestResponse('Gmail 已配置，请刷新页面后直接授权。');
    }
    const config =
      configured ?? (await prepareGmailImport(request, redirectUri, attempt.codeVerifier));
    if ('error' in config) return badRequestResponse(config.error);
    authorizationUrl = buildGmailAuthorizationUrl({ ...config, redirectUri }, attempt.state, {
      codeChallenge: attempt.codeChallenge,
    });
  } else {
    const config = container.mailOAuth.microsoftGraph;
    if (!config) {
      return badRequestResponse('尚未配置 Microsoft OAuth 客户端，请先设置 MICROSOFT_CLIENT_ID。');
    }
    authorizationUrl = buildMicrosoftGraphAuthorizationUrl(
      { ...config, redirectUri: mailOAuthRedirectUri(request, config.redirectUri) },
      attempt.state,
      config.tenant,
      {
        codeChallenge: attempt.codeChallenge,
      },
    );
  }
  const response = dataResponse({ authorizationUrl }, { headers: { 'Cache-Control': 'no-store' } });
  response.headers.append('Set-Cookie', attempt.cookie);
  return response;
}

/** 将路由片段限制为两种 OAuth provider。 */
function parseProvider(value: string): MailOAuthProvider | null {
  return value === 'gmail' || value === 'microsoft-graph' ? value : null;
}
