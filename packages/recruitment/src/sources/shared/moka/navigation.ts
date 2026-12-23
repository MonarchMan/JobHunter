import { classifyStatus, SourceError } from '@jobhunter/recruitment/source-contracts';
import type { Page, Response } from 'playwright';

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
