import { expect, test } from '@playwright/test';

test('Agent 运行显示实际成本和脱敏工具调用，明细区分币种、缺失用量与网络失败', async ({ page }) => {
  await page.goto('/tasks?range=all');
  const table = page.getByRole('table', { name: 'Agent 运行列表' });
  const row = table.getByRole('row').filter({ hasText: '职位分析' });
  await expect(table.getByRole('columnheader', { name: '错误' })).toBeVisible();
  await expect(table.getByRole('cell', { name: '未知错误' })).toBeVisible();
  await expect(row).toContainText('$0.0010');
  const cancelled = table
    .getByRole('row')
    .filter({ hasText: '简历画像提取' })
    .filter({ hasText: '已取消' });
  await expect(cancelled).toContainText('$0.0000');
  await row.getByRole('button', { name: '职位分析' }).click();
  const dialog = page.getByRole('dialog', { name: 'Agent 运行详情' });
  const tools = dialog.getByRole('table', { name: '工具调用' });
  await expect(tools.getByText('fixture.lookup', { exact: true }).first()).toBeVisible();
  await expect(dialog).not.toContainText(/fake-(config|input|cache|definition)/);
  const calls = dialog.getByRole('table', { name: '请求用量与费用' }).getByRole('row');
  await expect(dialog.getByText('3 处引用匹配到多个范围', { exact: true })).toBeVisible();
  await expect(dialog).not.toContainText(/understanding\.domains|请加长首尾/);
  await expect(calls.filter({ hasText: 'usage-fixture-model' }).first()).toContainText('$0.003000');
  await expect(calls.filter({ hasText: 'deepseek-fixture-model' })).toContainText('¥0.012000');
  await expect(
    calls.filter({ hasText: 'unknown-cost-fixture' }).getByRole('cell').nth(4),
  ).toHaveText('—');
  await expect(calls.filter({ hasText: 'network-failed-fixture' })).toContainText('网络连接失败');
  const unpriced = dialog.getByRole('link', { name: '未定价', exact: true });
  await unpriced.click();
  await expect(page.getByRole('searchbox', { name: '搜索供应商或模型' })).toHaveValue(
    'api.deepseek.com unpriced-fixture',
  );
  await page.getByRole('link', { name: '← 返回上一页' }).click();
  await expect(unpriced).toBeVisible();
});

test('供应商和模型筛选联动请求日志、分页和模型汇总，排除网络失败', async ({ page }) => {
  await page.goto('/tasks?tab=usage');
  await page.getByRole('button', { name: '暂停自动刷新' }).click();
  const scope = page.getByRole('combobox', { name: '供应商 / 模型' });
  const rows = page.getByRole('table').locator('tbody tr');
  await expect(rows).toHaveCount(20);
  await expect(rows.filter({ hasText: 'network-failed-fixture' })).toHaveCount(0);
  await expect(rows.filter({ hasText: 'deepseek-fixture-model' })).toContainText(
    'api.example.test',
  );
  await scope.click();
  await expect(page.getByRole('option', { name: 'network.example.test' })).toHaveCount(0);
  await page.getByRole('option', { name: 'api.example.test', exact: true }).hover();
  const models = page.getByRole('listbox', { name: '供应商 / 模型：api.example.test' });
  await models.getByRole('option', { name: 'usage-fixture-model' }).click();
  await expect(scope).toHaveText('api.example.test / usage-fixture-model');
  await page.getByRole('link', { name: '下一页', exact: true }).click();
  await expect(page).toHaveURL(/usagePage=2/);
  await expect(rows).toHaveCount(8);
  await expect(page.getByText('$0.08', { exact: true })).toBeVisible();
  const summary = page.getByRole('navigation', { name: '统计明细' });
  await summary.getByRole('link', { name: '模型', exact: true }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('usage-fixture-model');
});

test('切换币种保留请求数与用量，图表支持时段筛选', async ({ page }) => {
  await page.goto('/tasks?tab=usage');
  const requests = page.getByRole('button', { name: '请求数', exact: true }).locator('strong');
  const tokens = page.getByRole('button', { name: 'Tokens', exact: true }).locator('strong');
  const requestText = await requests.innerText();
  const tokenText = await tokens.innerText();
  await expect(page.getByText('$0.09', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '用量设置', exact: true }).click();
  await page.getByRole('combobox', { name: '币种', exact: true }).click();
  await page.getByRole('option', { name: 'CNY · 人民币', exact: true }).click();
  await page.getByRole('button', { name: '关闭用量设置' }).click();
  await expect(page.getByText('¥0.62', { exact: true })).toBeVisible();
  await expect(requests).toHaveText(requestText);
  await expect(tokens).toHaveText(tokenText);
  await page.getByRole('button', { name: '缓存命中率', exact: true }).click();
  const trend = page.getByRole('region', { name: '使用趋势' });
  await trend
    .getByRole('button', { name: /缓存命中率 .*%/ })
    .first()
    .click();
  await expect(page).toHaveURL(/bucket=\d+/);
  await page.getByRole('button', { name: /清除时段/ }).click();
  await expect(page).not.toHaveURL(/bucket=\d+/);
});

test('定价分页与搜索可用，自定义报价展示四位小数且编辑保留原值，删除需确认', async ({ page }) => {
  const reads: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'GET' && new URL(request.url()).pathname === '/api/settings/pricing')
      reads.push(request.url());
  });
  await page.goto('/tasks?tab=pricing');
  const table = page.getByRole('table', { name: '模型定价' });
  const rows = table.locator('tbody tr');
  await expect(rows).toHaveCount(20);
  const first = await rows.first().getByRole('rowheader').innerText();
  await page
    .getByRole('navigation', { name: '模型定价分页' })
    .getByRole('link', { name: '2', exact: true })
    .click();
  await expect(rows.first().getByRole('rowheader')).not.toHaveText(first);
  expect(reads).toEqual([]);
  await page.getByRole('button', { name: '新增定价' }).click();
  await page.getByLabel('供应商主机').fill('unused.example.test');
  await page.getByLabel('模型', { exact: true }).fill('unused-fixture');
  await page.getByRole('combobox', { name: '计价币种' }).click();
  await page.getByRole('option', { name: 'CNY', exact: true }).click();
  await page.getByRole('spinbutton', { name: '新增输入', exact: true }).fill('0');
  const price = page.getByLabel('输出', { exact: true });
  await price.fill('2.257891');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('searchbox')).toBeVisible();
  // 短时间内切回定价页也必须使用保存后的目录。
  const tabs = page.getByRole('navigation', { name: '任务视图' });
  await tabs.getByRole('link', { name: '用量统计' }).click();
  await expect(page.getByRole('combobox', { name: '供应商 / 模型' })).toBeVisible();
  await tabs.getByRole('link', { name: '模型定价' }).click();
  await page.getByRole('searchbox').fill('unused.example.test');
  const row = table.getByRole('row', { name: /unused-fixture/ });
  await expect(row).toContainText('2.2579');
  await row.getByRole('button', { name: /编辑/ }).click();
  await expect(price).toHaveValue('2.257891');
  await page.getByRole('button', { name: '取消', exact: true }).click();
  const remove = row.getByRole('button', { name: /删除/ });
  page.once('dialog', (dialog) => void dialog.dismiss());
  await remove.click();
  await expect(row).toBeVisible();
  page.once('dialog', (dialog) => void dialog.accept());
  await remove.click();
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('searchbox')).toHaveValue('unused.example.test');
  await expect(page.getByText('没有匹配的定价')).toBeVisible();
});
