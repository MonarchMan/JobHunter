import { expect, test, type Locator } from '@playwright/test';
import { webDiagnosticsSchema } from '@jobhunter/recruitment/contracts/web';

test('公共多选下拉保持展开，支持键盘复选、清空和状态并集分页', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/tasks?range=today');
  const form = page.getByRole('form', { name: '任务筛选' });
  const status = form.getByRole('combobox', { name: '状态', exact: true });
  const popup = page.getByRole('listbox', { name: '状态', exact: true });
  const option = (name: string): Locator => popup.getByRole('option', { name, exact: true });
  await page.getByRole('button', { name: '暂停自动刷新' }).click();
  await expect(status).toHaveText('全部');
  await status.focus();
  await page.keyboard.press('ArrowDown');
  await expect(popup).toBeVisible();
  await expect(option('全部')).toHaveAttribute('aria-selected', 'true');
  await expect(option('全部')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(option('等待中')).toBeFocused();
  const bounds = await status.boundingBox();
  await option('失败').click();
  await expect(status).toHaveText('失败');
  await option('警告').click();
  await expect(status).toHaveText('已选 2 项');
  await expect(option('失败')).toHaveAttribute('aria-selected', 'true');
  await expect(option('警告')).toHaveAttribute('aria-selected', 'true');
  await expect(option('全部')).toHaveAttribute('aria-selected', 'false');
  await page.keyboard.press('Space');
  await expect(status).toHaveText('失败');
  await page.keyboard.press('Space');
  await expect(status).toHaveText('已选 2 项');
  const expanded = await popup.boundingBox();
  if (!bounds || !expanded) throw new Error('多选下拉未显示');
  expect(Math.abs(bounds.x - expanded.x)).toBeLessThan(1);
  expect(Math.abs(bounds.width - expanded.width)).toBeLessThan(1);
  await page.keyboard.press('Escape');
  await expect(popup).toBeHidden();
  await expect(status).toBeFocused();

  const apply = form.getByRole('button', { name: '搜索', exact: true });
  await apply.click();
  await expect(page).toHaveURL(/status=failed%2Cwarning/);
  const tasks = page.getByRole('table', { name: '后台任务列表' });
  await expect(tasks.getByText('失败', { exact: true }).first()).toBeVisible();
  await expect(tasks.getByText('警告', { exact: true }).first()).toBeVisible();
  await page.getByRole('combobox', { name: '后台任务分页每页数量' }).click();
  await page.getByRole('option', { name: '50 条/页', exact: true }).click();
  await expect(page).toHaveURL(/status=failed%2Cwarning.*taskPageSize=50/);
  await tasks.getByRole('link', { name: '按尝试次数降序排列' }).click();
  await expect(tasks.getByRole('columnheader', { name: '尝试次数' })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
  await expect(status).toHaveText('已选 2 项');
  await page.setViewportSize({ width: 390, height: 844 });
  await status.click();
  await expect(option('失败')).toHaveAttribute('aria-selected', 'true');
  await expect(option('警告')).toHaveAttribute('aria-selected', 'true');
  const narrowTrigger = await status.boundingBox();
  const narrowPopup = await popup.boundingBox();
  if (!narrowTrigger || !narrowPopup) throw new Error('窄屏多选下拉未显示');
  expect(Math.abs(narrowTrigger.width - narrowPopup.width)).toBeLessThan(1);
  expect(Math.abs(narrowTrigger.x - narrowPopup.x)).toBeLessThan(1);
  expect(narrowPopup.x + narrowPopup.width).toBeLessThanOrEqual(390);
  await option('全部').click();
  await expect(status).toHaveText('全部');
  await expect(option('失败')).toHaveAttribute('aria-selected', 'false');
  await expect(option('警告')).toHaveAttribute('aria-selected', 'false');
  await apply.click();
  await expect(popup).toBeHidden();
  await expect.poll(() => new URL(page.url()).searchParams.has('status')).toBe(false);
  await page.goBack();
  await expect(status).toHaveText('已选 2 项');
});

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
