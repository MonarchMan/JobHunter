import { expect, test } from '@playwright/test';
import { webDiagnosticsSchema } from '@jobhunter/recruitment/contracts/web';

test('任务搜索与类型、状态和时间组合，并在刷新与排序时保留条件', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/tasks?taskPage=2&taskPageSize=10');
  const form = page.getByRole('form', { name: '任务筛选' });
  const table = page.getByRole('table', { name: '后台任务列表' });
  const search = form.getByRole('searchbox', { name: '搜索任务' });
  const submit = form.getByRole('button', { name: '搜索', exact: true });
  await page.getByRole('button', { name: '暂停自动刷新' }).click();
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
  const results = table.getByRole('button', { name: '职位详情同步', exact: true });
  await expect(results.first()).toBeVisible();
  // 重试用例可能已完成一个夹具批次；这里只断言仍失败的批次符合组合筛选。
  const count = await results.count();
  await expect(table.getByText('职位来源', { exact: true })).toHaveCount(0);
  await expect(table.getByText('失败', { exact: true })).toHaveCount(count);
  await results.first().click();
  const details = page.getByRole('dialog', { name: '任务详情' });
  const detailType = details.getByText('任务类型', { exact: true }).locator('..');
  await expect(detailType.getByText('职位来源', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(details).toHaveCount(0);
  const query = new URL(page.url()).searchParams;
  expect(Object.fromEntries(query)).toMatchObject({
    q: '腾讯校招同步',
    type: 'sourcing',
    status: 'failed',
    range: 'all',
    taskPageSize: '10',
  });
  expect(query.has('taskPage')).toBe(false);
  await page.reload();
  await expect(search).toHaveValue('腾讯校招同步');

  await page.setViewportSize({ width: 1440, height: 900 });
  await table.getByRole('link', { name: '按耗时降序排列' }).click();
  await expect(table.getByRole('columnheader', { name: '耗时' })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
  await expect(search).toHaveValue('腾讯校招同步');
  await expect(results).toHaveCount(count);
  await expect(table.getByText('职位来源', { exact: true })).toHaveCount(0);
  await form.getByRole('link', { name: '清除', exact: true }).click();
  await expect(search).toHaveValue('');
});

test('time range defaults to today, filters both lists and survives page size changes', async ({
  page,
}) => {
  await page.goto('/tasks');
  const range = page.getByRole('combobox', { name: '时间', exact: true });
  await expect(range).toContainText('当天');
  await expect(page.getByRole('button', { name: '数据库空间整理', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '招聘邮件分析', exact: true })).toHaveCount(0);
  for (const [value, label] of [
    ['7d', '近7天'],
    ['30d', '近30天'],
    ['all', '全部'],
  ] as const) {
    await range.click();
    await page.getByRole('option', { name: label, exact: true }).click();
    await page.getByRole('button', { name: '搜索', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`range=${value}`));
    await expect(range).toContainText(label);
  }
  // 历史任务不保证仍在第一页，以类型筛选核验时间范围。
  await page.goto('/tasks?range=all&type=maintenance.sqlite');
  await expect(page.getByRole('button', { name: '数据库空间整理', exact: true })).toBeVisible();
  await page.goto('/tasks?range=all');
  await expect(page.getByRole('button', { name: '招聘邮件分析', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: '后台任务分页每页数量' }).click();
  await page.getByRole('option', { name: '50 条/页', exact: true }).click();
  await expect(page).toHaveURL(/range=all/);
  await expect(range).toContainText('全部');
  for (const [query, historical] of [
    ['', false],
    ['?range=all', true],
    ['?range=invalid', false],
  ] as const) {
    const parameters = new URLSearchParams(query);
    parameters.set('type', 'maintenance.sqlite');
    const response = await page.request.get(`/api/tasks?${parameters.toString()}`);
    const body = (await response.json()) as { data: unknown };
    const result = webDiagnosticsSchema.parse(body.data);
    expect(result.tasks.some((task) => task.taskType === 'maintenance.sqlite')).toBe(historical);
    expect(result.agentRuns.some((run) => run.agentKey === 'recruitment-mail.classify')).toBe(
      historical,
    );
  }
  await page.getByRole('link', { name: '清除', exact: true }).click();
  await expect(range).toContainText('当天');
});
