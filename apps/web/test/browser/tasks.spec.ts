import { expect, test } from '@playwright/test';
import { openTasks, expectQuery } from './table-actions.js';
import { webTaskSchema } from '@jobhunter/recruitment/contracts/web';
import { detailBatchIds as ids } from '../fixtures/task-detail-batches.js';

test('默认地址清除未提交的筛选，不改变暂停状态', async ({ page }) => {
  await openTasks(page, '');
  const form = page.getByRole('form', { name: '任务筛选' });
  const search = form.getByRole('searchbox');
  const type = form.getByRole('combobox', { name: '类型' });
  await search.fill('未提交搜索');
  await type.click();
  await page.getByRole('option', { name: '简历处理' }).click();
  await form.getByRole('link', { name: '清除' }).click();
  await expect(search).toHaveValue('');
  await expect(type).toHaveText('全部');
  await expect(form.getByRole('button', { name: '恢复自动刷新' })).toBeVisible();
});

test('任务组合筛选重置分页，详情显示失败位置且不暴露采集原文', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await openTasks(page, 'taskPage=2&taskPageSize=10');
  const form = page.getByRole('form', { name: '任务筛选' });
  const table = page.getByRole('table', { name: '后台任务列表' });
  const search = form.getByRole('searchbox', { name: '搜索任务' });
  const submit = form.getByRole('button', { name: '搜索', exact: true });
  for (const [field, option] of [
    ['时间', '全部'],
    ['状态', '失败'],
    ['类型', '职位来源'],
  ] as const) {
    await form.getByRole('combobox', { name: field, exact: true }).click();
    await page.getByRole('option', { name: option, exact: true }).click();
  }
  await search.fill('腾讯校招同步');
  await submit.click();
  const row = table
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: `重试任务 ${ids.batch}` }) });
  await expect(row).toContainText('失败');
  await expectQuery(page, {
    q: '腾讯校招同步',
    type: 'sourcing',
    status: 'failed',
    range: 'all',
    taskPage: null,
  });
  await row.getByRole('button', { name: '职位详情同步' }).click();
  const details = page.getByRole('dialog', { name: '任务详情' });
  await expect(details.getByText('第 1 条 · 详情失败')).toBeVisible();
  await expect(details).not.toContainText('private-fixture-body');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1440, height: 900 });
  await table.getByRole('link', { name: '按耗时降序排列' }).click();
  await expect(table.getByRole('columnheader', { name: '耗时' })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
  await expect(search).toHaveValue('腾讯校招同步');
  await expect(row).toBeVisible();
});

test('列表重试批次失败项，阻止重叠点击，拒绝不带 CSRF 的写请求', async ({ page }) => {
  await openTasks(page, 'range=all&type=source.job-detail');
  const button = page.getByRole('button', { name: `重试任务 ${ids.otherBatch}`, exact: true });
  const row = page.getByRole('row').filter({ has: button });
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
    await row.getByRole('button', { name: '职位详情同步' }).click();
    const dialog = page.getByRole('dialog', { name: '任务详情' });
    await expect(dialog.getByRole('button', { name: /重试任务/ })).toBeDisabled();
    await page.keyboard.press('Escape');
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

test('重新打开 Agent 详情时显示最新请求明细', async ({ page }) => {
  await openTasks(page);
  const open = page.getByRole('button', { name: '职位分析', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Agent 运行详情' });
  let attempt = 0;
  await page.route('**/api/agent-runs/*', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { data: { billingCalls: [{ model: string }] } };
    body.data.billingCalls[0].model = `model-${String(++attempt)}`;
    await route.fulfill({ response, json: body });
  });
  for (const model of ['model-1', 'model-2']) {
    await open.click();
    await expect(dialog.getByText(model, { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(open).toBeFocused();
  }
});

test('取消失败后可重试，取消回执不打断翻页，返回后显示已取消', async ({ page }) => {
  const id = '018f0000-0000-7000-8000-000000000701';
  await openTasks(page, 'range=all&type=source.sync&taskPageSize=10');
  const cancel = page.getByRole('button', { name: `取消任务 ${id}` });
  const url = `**/api/tasks/${id}/cancel`;
  await page.route(
    url,
    (route) => route.fulfill({ status: 500, json: { error: { message: '模拟取消失败' } } }),
    { times: 1 },
  );
  await cancel.click();
  await expect(page.getByRole('alert').filter({ hasText: '模拟取消失败' })).toBeVisible();
  // 第二页请求已发出、尚未返回时交付取消回执，模拟慢网络下连续操作。
  const releaseCancel = Promise.withResolvers<undefined>();
  const releasePage = Promise.withResolvers<undefined>();
  await page.route(url, async (route) => {
    const response = await route.fetch();
    await releaseCancel.promise;
    await route.fulfill({ response });
  });
  const secondPage = /\/tasks\?.*\btaskPage=2\b/;
  let pageRequests = 0;
  await page.route(secondPage, async (route) => {
    pageRequests++;
    await releasePage.promise;
    await route.continue();
  });
  const pagination = page.getByRole('navigation', { name: '后台任务分页' });
  const second = pagination.getByRole('link', { name: '2', exact: true });
  const response = page.waitForResponse(url);
  await cancel.click();
  try {
    await Promise.all([page.waitForRequest(secondPage, { timeout: 8000 }), second.click()]);
    releaseCancel.resolve(undefined);
    expect((await response).ok()).toBe(true);
    await expect(page.getByText('取消请求已提交。', { exact: true })).toBeVisible();
  } finally {
    releaseCancel.resolve(undefined);
    releasePage.resolve(undefined);
  }
  await expect(second).toHaveAttribute('aria-current', 'page');
  expect(pageRequests).toBe(1);
  await pagination.getByRole('link', { name: '1', exact: true }).click();
  await expectQuery(page, { taskPage: null });
  await expect(cancel).toHaveCount(0);
  await expect(
    page.getByRole('row').filter({ has: page.getByRole('button', { name: `重试任务 ${id}` }) }),
  ).toContainText('已取消');
});

test('仅在任务详情中为连接故障显示检查网络或代理的建议', async ({ page }) => {
  const note = '请检查网络连接或代理设置，然后重试。';
  const errorSummary = '连接已中断。';
  await page.route(/\/api\/tasks\/[^/?]+$/, async (route) => {
    const response = await route.fetch();
    const { data } = (await response.json()) as { data: Record<string, unknown> };
    await route.fulfill({
      response,
      json: {
        data: {
          ...data,
          status: 'failed',
          diagnostic: null,
          sourceSync: null,
          errorCategory: 'network_temporary',
          errorSummary,
        },
      },
    });
  });
  await page.goto('/tasks?range=all');
  const table = page.getByRole('table', { name: '后台任务列表' });
  const title = table.getByRole('button', { name: '来源同步' }).first();
  const detail = page.getByRole('dialog', { name: '任务详情' });
  await title.click();
  await expect(detail.getByText(errorSummary, { exact: true })).toBeVisible();
  await expect(detail.getByText(note, { exact: true })).toBeVisible();
  await detail.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(detail).toBeHidden();
  await expect(table.getByText(note, { exact: true })).toHaveCount(0);
});

test('同步详情展示扫描结果，查看来源职位后可返回任务', async ({ page }) => {
  const original = '/tasks?range=all&type=source.sync&status=succeeded&taskPageSize=10&agentPage=2';
  await page.goto(original);
  await page.getByRole('button', { name: '来源同步', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '任务详情' });
  await expect(dialog.getByText('3 / 0 / 0', { exact: true })).toBeVisible();
  await dialog.getByRole('link', { name: '官网同步信息' }).click();
  await expect(page.getByRole('heading', { name: '职位列表' })).toBeVisible();
  await expectQuery(page, {
    source: 'official',
    category: 'campus',
    company: '腾讯校招',
    sourceSlug: 'browser-fixture-tencent-campus',
  });
  await page.getByRole('link', { name: '← 返回上一页' }).click();
  await expect(dialog).toBeVisible();
  await expectQuery(page, {
    type: 'source.sync',
    status: 'succeeded',
    agentPage: '2',
    taskPageSize: '10',
  });
  await page.keyboard.press('Escape');
  await expectQuery(page, { task: null });
  await page.getByRole('link', { name: '按耗时降序排列' }).click();
  await expectQuery(page, { taskSort: 'duration', task: null });
  await expect(dialog).toBeHidden();
});
