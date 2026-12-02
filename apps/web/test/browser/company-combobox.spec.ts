import { expect, test } from '@playwright/test';

test('职位公司筛选使用公共箭头并随列表展开和收起', async ({ page }) => {
  await page.goto('/jobs');
  await page.getByText('筛选职位', { exact: true }).click();
  const toggle = page.getByRole('button', { name: /公司选项/ });
  const arrow = toggle.locator('svg');
  const options = page.getByRole('listbox', { name: '公司选项' });
  // 1、通过实际图标路径与旋转状态覆盖字符箭头和展开状态不同步的回归。
  const standard = page.getByRole('combobox', { name: '个人资料版本' }).locator('svg');
  await expect(arrow).toBeVisible();
  expect(await arrow.innerHTML()).toBe(await standard.innerHTML());
  await toggle.click();
  await expect(options).toBeVisible();
  await expect(arrow).toHaveCSS('transform', 'matrix(-1, 0, 0, -1, 0, 0)');
  await toggle.click();
  await expect(options).toBeHidden();
  await expect(arrow).toHaveCSS('transform', 'none');
});
