import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

for (const width of [1280, 768]) {
  for (const route of [
    '/',
    '/jobs',
    '/interview',
    '/interview/experiences',
    '/profile',
    '/sources',
    '/tasks',
  ]) {
    test(`${route} has no accessibility violations at ${String(width)}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(route);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width);
      const result = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(result.violations).toEqual([]);
      if (route === '/jobs') {
        const score = page.locator('[data-row-detail-link]:visible').first();
        await expect(score).toHaveCSS('text-decoration-line', 'none');
        await expect(score).toHaveAttribute('data-score-band', 'high');
        await expect(score).toHaveAttribute('title', '高契合');
        if (width > 900) await expect(score).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
        await score.hover();
        if (width > 900) await expect(score).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
        await expect(score).toHaveCSS('text-decoration-line', 'none');
        await score.focus();
        await expect(score).toHaveCSS('outline-style', 'solid');
      }
    });
  }
}

test('filter controls and diagnostic tables expose semantic names', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/jobs');
  await page
    .locator('details')
    .filter({ hasText: '筛选职位' })
    .getByText(/^筛选职位/)
    .click();
  await expect(page.getByRole('form', { name: '职位筛选' })).toBeVisible();
  await expect(page.getByLabel('关键词')).toBeVisible();
  await expect(page.getByLabel('最低分', { exact: true })).toBeVisible();

  await page.goto('/tasks');
  for (const caption of ['后台任务列表', 'Agent 运行列表']) {
    await expect(page.getByRole('table', { name: caption })).toBeVisible();
  }
});

test('keyboard can skip navigation, filter jobs and return to the list', async ({ page }) => {
  await page.goto('/jobs');
  // 列表就绪后再开始完整的键盘操作，避免焦点落在即将卸载的流式占位页。
  await expect(page.getByRole('table', { name: '可投递职位列表' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: '跳到主要内容' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();

  await page
    .locator('details')
    .filter({ hasText: '筛选职位' })
    .getByText(/^筛选职位/)
    .click();
  await page.getByLabel('关键词').fill('Agent');
  await page.getByRole('button', { name: '搜索', exact: true }).press('Enter');
  await expect(page).toHaveURL(/q=Agent/);
  await expect(page.getByRole('heading', { name: '职位列表' })).toBeVisible();
  await page.getByRole('link', { name: 'JobHunter' }).focus();
  await expect(page.getByRole('link', { name: 'JobHunter' })).toBeFocused();
});

test('resume preview dialog is accessible and traps keyboard focus', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/profile');
  await expect(page.locator('[data-resume-editor]')).toBeVisible({ timeout: 45_000 });
  await page.getByRole('button', { name: '预览' }).click();
  const dialog = page.getByRole('dialog', { name: '简历预览' });
  await expect(dialog).toBeVisible();
  const result = await new AxeBuilder({ page })
    .include('[data-resume-preview-dialog]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(result.violations).toEqual([]);
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: '返回编辑' })).toBeFocused();
});
