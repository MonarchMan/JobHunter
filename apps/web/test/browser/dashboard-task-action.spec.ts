import { expect, test } from '@playwright/test';

test('task action is charcoal and retains only the card accent', async ({ page }, testInfo) => {
  await page.goto('/');
  const card = page.locator('section[aria-labelledby="next-action-title"]');
  const action = card.getByRole('link', { name: '查看任务' });
  await expect(card.getByRole('heading', { name: '需要处理' })).toBeVisible();
  const summary = card.getByText(/^\d+ 个任务需要处理$/);
  await expect(summary).toBeVisible();
  const count = Number(/^\d+/.exec(await summary.innerText())?.[0]);
  expect(count).toBeGreaterThanOrEqual(2);
  await expect(card.locator('[class*="cursorIcon"]')).toHaveCount(0);
  await expect(card.locator('[class*="actionState"]')).toHaveCSS('border-left-width', '3px');
  await expect(action).toHaveCSS('background-color', 'rgb(17, 24, 39)');
  await action.hover();
  await expect(action).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await page.mouse.move(0, 0);
  await action.focus();
  await expect(action).toBeFocused();
  await expect(action).toHaveAttribute('href', '/tasks?range=today&status=failed%2Cwarning');
  await page.screenshot({ path: testInfo.outputPath('desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(action).toBeVisible();
  await expect(action).toHaveCSS('background-color', 'rgb(17, 24, 39)');
  await action.click();
  await expect(page).toHaveURL(/\/tasks\?range=today&status=failed%2Cwarning$/);
  await expect(page.getByRole('combobox', { name: '时间' })).toHaveText('当天');
  const status = page.getByRole('combobox', { name: '状态' });
  await expect(status).toHaveText('已选 2 项');
  await status.click();
  const options = page.getByRole('listbox', { name: '状态' });
  await expect(options.getByRole('option', { name: '失败', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(options.getByRole('option', { name: '警告', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(options.getByRole('option', { name: '失败或警告', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  const pagination = page.getByRole('navigation', { name: '后台任务分页' });
  await expect(pagination.getByText(`共 ${String(count)} 条`, { exact: true })).toBeVisible();
  const tasks = page.getByRole('table', { name: '后台任务列表' });
  await expect(tasks.getByText('失败', { exact: true }).first()).toBeVisible();
  await expect(tasks.getByText('警告', { exact: true }).first()).toBeVisible();
  await expect(tasks.getByRole('button', { name: '数据库空间整理', exact: true })).toHaveCount(0);
});
