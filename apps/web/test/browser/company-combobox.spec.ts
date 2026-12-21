import { expect, test } from '@playwright/test';

test('职位公司筛选支持多选、清空并保留公共箭头行为', async ({ page }) => {
  await page.goto('/jobs');
  await page.getByText('筛选职位', { exact: true }).click();
  const toggle = page.getByRole('combobox', { name: '公司', exact: true });
  const arrow = toggle.locator('svg');
  const options = page.getByRole('listbox', { name: '公司', exact: true });
  // 1、通过实际图标路径与旋转状态覆盖字符箭头和展开状态不同步的回归。
  const standard = page.getByRole('combobox', { name: '个人资料版本' }).locator('svg');
  await expect(arrow).toBeVisible();
  expect(await arrow.innerHTML()).toBe(await standard.innerHTML());
  await toggle.click();
  await expect(options).toBeVisible();
  await toggle.click();
  await expect(options).toBeHidden();
  // 2、连续选择两个公司后保持展开，以逗号查询格式提交并集条件。
  await toggle.click();
  const first = options.getByRole('option').nth(1);
  const second = options.getByRole('option').nth(2);
  const firstName = (await first.textContent())?.trim() ?? '';
  const secondName = (await second.textContent())?.trim() ?? '';
  await first.click();
  await second.click();
  await expect(options.getByRole('option', { selected: true })).toHaveCount(2);
  await toggle.click();
  await expect(toggle).toContainText('已选 2 项');
  await page.getByRole('button', { name: '搜索', exact: true }).click();
  await expect(page).toHaveURL(
    new RegExp(
      `company=${encodeURIComponent(`${firstName},${secondName}`).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`,
    ),
  );

  // 3、“全部公司”清空选择，空条件表示全部可见公司。
  await page.getByText('筛选职位', { exact: true }).click();
  await toggle.click();
  await options.getByRole('option', { name: '全部公司', exact: true }).click();
  await expect(options.getByRole('option', { selected: true })).toHaveCount(1);
  await options.getByRole('option', { name: '全部公司', exact: true }).press('Escape');
  await expect(options).toBeHidden();
  await expect(toggle).toContainText('全部公司');
});
