import { PlatformError, platformHttpError } from '@jobhunter/recruitment/platform-contracts';

/** 只在官网路径或标题明确指向短信验证时保留验证方式，不保存原始地址和标题。 */
function smsVerification(status: number | null): PlatformError {
  return new PlatformError('access_blocked', null, 'verification_required', {
    ...(status === null ? {} : { httpStatus: status }),
    verificationMethod: 'sms',
  });
}

/** 安全中心路径忽略大小写、尾斜线与查询参数，不根据其他路径中的关键词推断验证方式。 */
export function liepinVerificationError(
  url: URL,
  status: number | null,
): PlatformError | undefined {
  if (url.origin !== 'https://safe.liepin.com' || url.username || url.password) return undefined;
  const path = url.pathname.toLowerCase().replace(/\/$/, '');
  if (path === '/v/intercept/verifysms') return smsVerification(status);
  if (path.startsWith('/v/intercept/'))
    return platformHttpError('access_blocked', status, 'redirect_challenge');
  return undefined;
}

/** HTTP 与浏览器对 200 HTML 使用相同的标题判定，不从脚本、注释或职位正文猜测验证方式。 */
export function liepinTitleError(html: string): PlatformError | undefined {
  const head = html
    .split(/<body\b/i, 1)[0]
    ?.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  const title = /<title\b[^>]*>([^<]{0,150})<\/title\s*>/i.exec(head ?? '')?.[1]?.trim();
  if (!title) return undefined;
  // 短信验证必须是独立的标题项，不能把职位名中的“短信验证开发”等文字当成短信拦截。
  if (/(?:^|[-_—|｜：:\s])(?:手机)?短信验证(?:码)?(?:$|[-_—|｜：:\s])/.test(title))
    return smsVerification(200);
  if (/安全中心|安全验证|人机验证/.test(title))
    return platformHttpError('access_blocked', 200, 'verification_required');
  if (/登录猎聘|猎聘登录|用户登录|账号登录/.test(title))
    return platformHttpError('access_blocked', 200, 'redirect_login');
  return undefined;
}
