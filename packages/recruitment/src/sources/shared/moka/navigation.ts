import { classifyStatus, SourceError } from '@jobhunter/recruitment/source-contracts';
import type { Page, Request, Response } from 'playwright';

/** 官网脚本可能吞掉真实失败。只核对本次同源职位接口，忽略埋点、图片和推荐接口。 */
export async function withMokaRequest<T>(
  page: Page,
  endpoint: URL,
  invoke: () => Promise<T>,
): Promise<T> {
  const failed = Promise.withResolvers<never>();
  const matches = (value: string): boolean => {
    const url = new URL(value);
    return url.origin === endpoint.origin && url.pathname === endpoint.pathname;
  };
  const onResponse = (response: Response): void => {
    if (response.status() < 400 || !matches(response.url())) return;
    try {
      checkMokaResponse(response);
    } catch (error) {
      failed.reject(error);
    }
  };
  const onFailure = (request: Request): void => {
    if (!matches(request.url())) return;
    failed.reject(
      new SourceError('temporary', 'Moka 职位请求网络异常。', {
        cause: new Error(request.failure()?.errorText ?? 'Network error'),
      }),
    );
  };
  page.on('response', onResponse);
  page.on('requestfailed', onFailure);
  try {
    // 拒绝响应到达后无需继续等网页呈现，页面仍由调用方负责回收。
    return await Promise.race([failed.promise, Promise.resolve().then(invoke)]);
  } finally {
    page.off('response', onResponse);
    page.off('requestfailed', onFailure);
  }
}

/** Moka 的公开入口和职位请求可能返回拦截页；不得把拒绝访问当成空列表或结构漂移。 */
export function checkMokaResponse(response: Response): void {
  const status = response.status();
  if (status === 401 || status === 403 || status === 405)
    throw new SourceError('access_blocked', `Moka 招聘门户拒绝访问（HTTP ${String(status)}）。`);
  if (status >= 400) classifyStatus(status, new Headers(response.headers()));
}

/** 导航完成即检查，避免在拦截页面上继续等待官网脚本。 */
export async function checkMokaNavigation(page: Page, response: Response | null): Promise<void> {
  if (!response) return;
  checkMokaResponse(response);
  if (
    await page
      .getByText(/^(访问验证|安全验证)$|您的访问被阻断/u)
      .first()
      .isVisible()
  )
    throw new SourceError('access_blocked', 'Moka 招聘门户要求访问验证。');
}
