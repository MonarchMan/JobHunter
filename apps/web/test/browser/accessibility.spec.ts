import { AxeBuilder } from '@axe-core/playwright';
import { openTasks } from './table-actions.js';
import { expect, test } from '@playwright/test';

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

// 列表、表单、导航、对话分别选取代表页面，完整路由的窄屏溢出由页面巡检覆盖。
for (const [group, width, routes] of [
  ['桌面导航与列表', 1280, ['/', '/jobs', '/tasks']],
  ['平板筛选与内容', 768, ['/sources', '/profile', '/interview', '/interview/experiences']],
] as const) {
  test(`${group}符合 WCAG A 和 AA 要求`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const route of routes) {
      await test.step(route, async () => {
        await page.goto(route);
        await expect(page.locator('h1')).toBeVisible();
        const result = await new AxeBuilder({ page }).withTags(tags).analyze();
        expect(result.violations).toEqual([]);
      });
    }
  });
}

test('键盘可跳过导航，首次打开下拉框选择并保留焦点', async ({ page }) => {
  await page.goto('/jobs?status=active');
  const trigger = page.getByRole('combobox', { name: '状态', exact: true });
  await expect(trigger).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: '跳到主要内容' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();
  await trigger.press('Enter');
  await expect(page.getByRole('option', { name: '仅在招' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(trigger).toBeFocused();
  await expect(trigger).toContainText('仅待确认');
  await page.getByRole('button', { name: '搜索', exact: true }).press('Enter');
  await expect(page).toHaveURL(/status=stale/);
});

test('手机简历预览限制键盘焦点并通过无障碍扫描', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/profile');
  await page.getByRole('button', { name: '预览' }).click();
  const dialog = page.getByRole('dialog', { name: '简历预览' });
  await expect(dialog).toBeVisible();
  const result = await new AxeBuilder({ page })
    .include('[data-resume-preview-dialog]')
    .withTags(tags)
    .analyze();
  expect(result.violations).toEqual([]);
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: '返回编辑' })).toBeFocused();
});

test('窄屏任务表可键盘滚动，维护审计只读且关闭详情后焦点回到原行', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await openTasks(page, 'range=all&type=maintenance.sqlite');
  for (const name of ['后台任务列表', 'Agent 运行列表']) {
    const scroll = page.getByRole('region', { name, exact: true });
    await expect(scroll).toHaveAttribute('tabindex', '0');
    await scroll.focus();
    await expect(scroll).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => scroll.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
  }
  const row = page.getByRole('row').filter({ hasText: '数据库空间整理' });
  const trigger = row.getByRole('button', { name: '数据库空间整理' });
  const actions = /重试任务|取消任务/;
  await expect(row.getByRole('button', { name: actions })).toHaveCount(0);
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog', { name: '任务详情' });
  await expect(dialog).toContainText('系统自动维护');
  await expect(dialog.getByRole('button', { name: actions })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});
