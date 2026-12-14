import { expect, test } from '@playwright/test';
import { webTaskSchema } from '@jobhunter/recruitment/contracts/web';
import { detailBatchIds as ids } from '../fixtures/task-detail-batches.js';

test('列表重试批次失败项，阻止重叠点击，拒绝不带 CSRF 的写请求', async ({ page }) => {
  await page.goto('/tasks?range=all&type=source.job-detail');
  await page.getByRole('button', { name: '暂停自动刷新' }).click();
  const button = page.getByRole('button', { name: `重试失败项 ${ids.otherBatch}`, exact: true });
  await expect(button).toBeVisible();
  const denied = await page.request.post(`/api/tasks/${ids.otherBatch}/retry`, {
    data: { targetKind: 'source_job_detail_batch', idempotencyToken: 'forbidden-retry' },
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
    expect(requests[0]).toMatchObject({ targetKind: 'source_job_detail_batch' });
  } finally {
    hold.resolve(undefined);
  }
  await expect(button).toHaveCount(0);
  const response = await page.request.get(
    `/api/tasks/${ids.otherBatch}?kind=source_job_detail_batch`,
  );
  const body = (await response.json()) as { data: unknown };
  expect(webTaskSchema.parse(body.data).jobDetailBatch?.counts).toMatchObject({
    total: 2,
    pending: 2,
    failed: 0,
  });
});

test('窄屏批次详情分页，单项失败可重发，成功后即时更新子任务与批次统计', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tasks?range=all&type=source.job-detail');
  await page.getByRole('button', { name: '暂停自动刷新' }).click();
  const row = page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: `重试失败项 ${ids.batch}`, exact: true }) });
  await row.getByRole('button', { name: '职位详情同步', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const children = dialog.getByRole('table', { name: '职位详情子任务' });
  await expect(children.locator('tbody tr')).toHaveCount(25);
  const next = dialog.getByRole('button', { name: '下一页', exact: true });
  await next.click();
  await expect(children.locator('tbody tr')).toHaveCount(2);
  await expect(next).toBeDisabled();
  await dialog.getByRole('button', { name: '上一页', exact: true }).click();
  await expect(children.locator('tbody tr')).toHaveCount(25);
  const button = children.getByRole('button', { name: `重试任务 ${ids.child(0)}`, exact: true });
  const tokens: string[] = [];
  await page.route(`**/api/tasks/${ids.child(0)}/retry`, async (route) => {
    const body = route.request().postDataJSON() as { idempotencyToken: string };
    tokens.push(body.idempotencyToken);
    if (tokens.length === 1) {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: { message: '测试暂时不可用' } }),
      });
    } else await route.continue();
  });
  await button.click();
  await expect(page.getByText('测试暂时不可用', { exact: true })).toBeVisible();
  await expect(button).toBeEnabled();
  await button.click();
  await expect(button).toHaveCount(0);
  expect(tokens).toHaveLength(2);
  expect(tokens[0]).toBe(tokens[1]);
  // 父批次仍在执行，但失败成员仍可通过批次按钮重试。
  const batchRetry = dialog.getByRole('button', { name: `重试失败项 ${ids.batch}`, exact: true });
  await expect(batchRetry).toBeEnabled();
  await expect(
    children.getByRole('button', { name: `重试任务 ${ids.child(1)}`, exact: true }),
  ).toBeEnabled();
  await batchRetry.click();
  await expect(batchRetry).toHaveCount(0);
  await expect(children.getByRole('button', { name: /^重试任务 / })).toHaveCount(0);
  const response = await page.request.get(`/api/tasks/${ids.batch}?kind=source_job_detail_batch`);
  const body = (await response.json()) as { data: unknown };
  expect(webTaskSchema.parse(body.data).jobDetailBatch?.counts).toMatchObject({
    total: 27,
    failed: 0,
    running: 1,
    cancelled: 1,
    succeeded: 22,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test('子任务接口校验分页和批次身份，审计记录不出现无效操作', async ({ page }) => {
  expect((await page.request.get(`/api/tasks/${ids.batch}/children?page=0`)).status()).toBe(400);
  expect((await page.request.get(`/api/tasks/${ids.child(0)}/children`)).status()).toBe(404);
  await page.goto('/tasks?range=all&type=maintenance.sqlite');
  const table = page.getByRole('table', { name: '后台任务列表' });
  await expect(table.getByRole('button', { name: '数据库空间整理', exact: true })).toBeVisible();
  await expect(table.getByRole('button', { name: /重试|取消/ })).toHaveCount(0);
});
