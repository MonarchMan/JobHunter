import { expect, test } from '@playwright/test';

test('当前平台在高级连接设置保存请求间隔并清空恢复默认', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/sources?channel=platform&provider=boss');
  const interval = page.getByLabel('请求间隔（秒）');
  await expect(interval).not.toBeVisible();
  await page.getByText('高级连接设置', { exact: true }).click();
  await interval.fill('1.25');
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/settings/runtime') && response.request().method() === 'PATCH',
  );
  await page.getByRole('button', { name: '保存请求间隔' }).click();
  const response = await saved;
  expect(response.status(), await response.text()).toBe(200);
  expect(response.request().postDataJSON()).toMatchObject({
    group: 'providerIntervals',
    intervals: { boss: 1250 },
  });
  await page.reload();
  await page.getByText('高级连接设置', { exact: true }).click();
  await expect(interval).toHaveValue('1.25');
  await interval.fill('');
  const cleared = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/settings/runtime') && response.request().method() === 'PATCH',
  );
  await page.getByRole('button', { name: '保存请求间隔' }).click();
  expect((await cleared).request().postDataJSON()).toMatchObject({
    group: 'providerIntervals',
    intervals: { boss: null },
  });
  await page.reload();
  await page.getByText('高级连接设置', { exact: true }).click();
  await expect(interval).toHaveValue('');
  await page.goto('/settings#settings-runtime');
  await expect(page.getByRole('group', { name: '平台独立等待' })).toHaveCount(0);
});
