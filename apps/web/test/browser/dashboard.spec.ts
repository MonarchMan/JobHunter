import { expect, test } from '@playwright/test';
import { expectQuery } from './table-actions.js';

test('菜单与标签导航保留页面，后退恢复任务列表，窄屏可返回工作台', async ({ page }) => {
  await page.goto('/jobs');
  const origin = await page.evaluate(() => performance.timeOrigin);
  const nav = page.getByRole('navigation', { name: '主导航' });
  // 快速进入菜单和页签时，指针经过与聚焦不应额外请求目标页面。
  const requests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/tasks') requests.push(url.searchParams.get('tab') ?? 'tasks');
  });
  await nav.getByRole('link', { name: '任务', exact: true }).click();
  const tabs = page.getByRole('navigation', { name: '任务视图' });
  const usage = tabs.getByRole('link', { name: '用量统计' });
  await usage.click();
  await expect(usage).toHaveAttribute('aria-current', 'page');
  await expect(page).toHaveURL(/\/tasks\?tab=usage$/);
  expect(requests).toEqual(['tasks', 'usage']);
  await page.goBack();
  await expect(page.getByRole('table', { name: '后台任务列表' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await nav.getByRole('link', { name: '工作台', exact: true }).click();
  await expect(page.getByRole('heading', { name: '工作台概览' })).toBeVisible();
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(origin);
  const resources = page.getByRole('region', { name: '面试充电站' });
  await expect(resources.getByRole('link').first()).toBeVisible();
  await expect(
    resources.locator(
      'a:not([href^="https://"][target="_blank"][rel~="noopener"][rel~="noreferrer"])',
    ),
  ).toHaveCount(0);
});

test('日程定位应聘进展，面试准备携带公司岗位并恢复日程', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '展开招聘日程' }).click();
  const calendar = page.getByRole('dialog', { name: '招聘日程' });
  await calendar.getByRole('button').filter({ hasText: '技术一面' }).click();
  await calendar.getByRole('link', { name: '查看应聘进展' }).click();
  await expect(page.getByRole('heading', { name: '应聘进展' }).last()).toBeVisible();
  const applicationId = new URL(page.url()).searchParams.get('application');
  expect(applicationId).toBeTruthy();
  const application = page.locator('details[open]').filter({ hasText: 'AI 应用工程师' });
  await expect(application).toBeVisible();
  await application.getByRole('link', { name: '面试准备' }).click();
  await expect(page.getByRole('textbox', { name: '目标岗位' })).toHaveValue('AI 应用工程师');
  const research = new URL(page.url()).searchParams;
  expect(research.get('company')).toBe('未来科技');
  expect(research.get('role')).toBe('AI 应用工程师');
  await page.getByRole('link', { name: '← 返回上一页' }).click();
  await expect(application).toBeVisible();
  expect(new URL(page.url()).searchParams.get('application')).toBe(applicationId);
  await page.getByRole('link', { name: '← 返回上一页' }).click();
  await expect(calendar).toBeVisible();
  await expect(calendar.getByText('未来科技 · AI 应用工程师')).toBeVisible();
});

test('工作台沿用统计币种并可直达当天用量', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    document.cookie = 'usage-currency=CNY; Path=/';
  });
  await page.reload();
  const usage = page.getByRole('region', { name: '今日用量' });
  await expect(usage.getByText('¥0.62', { exact: true })).toBeVisible();
  await usage.getByRole('link', { name: '查看用量' }).click();
  await expect(page).toHaveURL(/\/tasks\?tab=usage&range=today$/);
  await expect(page.getByRole('button', { name: '成本', exact: true })).toContainText('¥0.62');
});

test('待处理卡片跳转到当天失败和警告任务，数量与列表一致', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const card = page.getByRole('region', { name: '需要处理' });
  const summary = await card.getByText(/^\d+ 个任务需要处理$/).innerText();
  const count = Number.parseInt(summary, 10);
  expect(count).toBeGreaterThanOrEqual(2);
  await card.getByRole('link', { name: '查看任务' }).click();
  await expectQuery(page, { range: 'today', status: 'failed,warning' });
  await expect(page.getByRole('navigation', { name: '后台任务分页' })).toContainText(
    `共 ${String(count)} 条`,
  );
  const table = page.getByRole('table', { name: '后台任务列表' });
  for (const status of ['失败', '警告'])
    await expect(table.getByText(status, { exact: true }).first()).toBeVisible();
});
