import { expect, test } from '@playwright/test';
import type { WebApplicationProgress } from '@jobhunter/recruitment/contracts/application-progress-web';

test('我的页使用应聘进展页签作为唯一标题，独立页面保留标题和面试入口', async ({ page }) => {
  const title = page.getByRole('heading', { name: '应聘进展', exact: true });
  const application = page.locator('details').filter({ hasText: 'AI 应用工程师' });
  const summary = application.locator('summary');
  await page.goto('/my?tab=profile');
  const tabs = page.getByRole('navigation', { name: '我的页面分区' });
  await tabs.getByRole('link', { name: '应聘进展' }).click();
  await expect(summary).toBeVisible();
  await expect(title).toHaveCount(1);
  await expect(tabs.getByRole('heading', { level: 1 })).toHaveText('应聘进展');
  await expect(page.getByText('按公司查看岗位流程与面试记录')).toHaveCount(0);

  await page.goto('/applications');
  await expect(title).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('应聘进展');
  await summary.click();
  await expect(application.getByRole('link', { name: '面试准备', exact: true })).toBeVisible();
});

test('应聘进展展开后显示面试的完整日期时间，窄屏可收起并重新展开', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/my?tab=applications');
  // 夹具相对启动时间安排面试，取其精确时间核对页面，避免午夜跨日误判。
  const response = await page.request.get('/api/applications');
  const { data } = (await response.json()) as { data: WebApplicationProgress };
  const round = data.companies
    .flatMap((company) => company.applications)
    .flatMap((application) => application.rounds)
    .find((item) => item.label === '技术一面');
  const instant = round?.schedule?.scheduledStartAt;
  if (!instant) throw new Error('夹具缺少技术一面的精确时间');
  const expected = new Date(instant).toLocaleString('zh-CN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Shanghai',
  });
  const summary = page.locator('summary').filter({ hasText: 'AI 应用工程师' });
  const timeline = page.getByRole('region', { name: '面试时间线' });
  await summary.click();
  await expect(timeline).toContainText(expected);
  await expect(timeline).not.toContainText('时间待定');
  await summary.press('Enter');
  await expect(timeline).toBeHidden();
  await summary.press('Enter');
  await expect(timeline).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
