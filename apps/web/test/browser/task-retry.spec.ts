import { expect, test } from '@playwright/test';
import { webTaskSchema } from '@jobhunter/recruitment/contracts/web';
import { detailBatchIds as ids } from '../fixtures/task-detail-batches.js';

test('同步任务直接展示来源扫描摘要', async ({ page }) => {
  await page.goto('/tasks?range=all&type=source.sync&status=succeeded');
  await page.getByRole('button', { name: '来源同步', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('官网同步信息')).toBeVisible();
  await expect(dialog.getByText('3 / 0 / 0', { exact: true })).toBeVisible();
  await expect(dialog.getByText('子任务')).toHaveCount(0);
});

test('列表重试批次失败项，阻止重叠点击，拒绝不带 CSRF 的写请求', async ({ page }) => {
  await page.goto('/tasks?range=all&type=source.job-detail');
  await page.getByRole('button', { name: '暂停自动刷新' }).click();
  const button = page.getByRole('button', { name: `重试任务 ${ids.otherBatch}`, exact: true });
  await expect(button).toBeVisible();
  const denied = await page.request.post(`/api/tasks/${ids.otherBatch}/retry`, {
    data: { targetKind: 'task', idempotencyToken: 'forbidden-retry' },
  });
  expect(denied.status()).toBe(403);
  const hold = Promise.withResolvers<undefined>();
  const requests: unknown[] = [];
  await page.route(`**/api/tasks/${ids.otherBatch}/retry`, async (route) => {
    requests.push(route.request().postDataJSON());
    await hold.promise;
    await route.continue();
  });
  try {
    await button.evaluate((element: HTMLButtonElement) => {
      element.click();
      element.click();
    });
    await expect(button).toBeDisabled();
    await expect.poll(() => requests.length).toBe(1);
    expect(requests[0]).toMatchObject({ targetKind: 'task' });
  } finally {
    hold.resolve(undefined);
  }
  await expect(button).toHaveCount(0);
  const response = await page.request.get(`/api/tasks/${ids.otherBatch}`);
  const body = (await response.json()) as { data: unknown };
  expect(webTaskSchema.parse(body.data).jobDetailBatch?.counts).toMatchObject({
    total: 2,
    pending: 2,
    failed: 0,
  });
});

test('窄屏详情直接展示失败位置，不显示子任务', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tasks?range=all&type=source.job-detail');
  await page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: `重试任务 ${ids.batch}` }) })
    .getByRole('button', { name: '职位详情同步' })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('第 1 条 · 详情失败')).toBeVisible();
  await expect(dialog.getByText('子任务')).toHaveCount(0);
  const jobsLink = dialog.getByRole('link', { name: '职位', exact: true });
  const actionBar = jobsLink.locator('..');
  await expect(actionBar).toHaveCSS('justify-content', 'center');
  await expect(actionBar.getByRole('button', { name: `重试任务 ${ids.batch}` })).toBeVisible();
  await expect(dialog.getByLabel('职位详情同步统计').getByRole('link')).toHaveCount(0);
});
