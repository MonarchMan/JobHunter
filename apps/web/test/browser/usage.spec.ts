import { expect, test } from '@playwright/test';

test('usage tab shares filters across totals, charts, models and paginated logs', async ({
  page,
}) => {
  // 隔离开发服务器首次访问任务页时需要现场编译路由。
  test.setTimeout(90_000);
  await page.goto('/tasks');
  const usageTab = page.getByRole('link', { name: '用量统计', exact: true });
  await usageTab.click();
  await expect(usageTab).toHaveText('用量统计');
  await expect(page.getByText('$0.09', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('region', { name: '使用趋势' }).getByRole('button', { name: /00:00 Tokens / }),
  ).toHaveCount(1);
  // 筛选回归只观察用户触发的导航，避免定时刷新插入测试序列。
  await page.getByRole('button', { name: '暂停自动刷新' }).click();
  await expect(page.getByText(/次请求未定价/)).toHaveCount(0);
  await expect(page.locator('[title*="次请求未定价"]')).toHaveCount(0);
  await expect(page.getByRole('cell', { name: 'network-failed-fixture', exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByRole('combobox', { name: '币种', exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('cell', { name: 'deepseek-fixture-model', exact: true }),
  ).toBeVisible();
  await expect(page.locator('select:visible')).toHaveCount(0);
  await expect(page.getByRole('columnheader')).toHaveText([
    '时间',
    '应用',
    '供应商',
    '模型',
    '成本',
    '新增输入',
    '输出',
    '缓存命中',
    '速度 ?',
    '首字 ?',
  ]);
  const usageRow = page.getByRole('row').filter({
    has: page.getByRole('cell', { name: 'deepseek-fixture-model', exact: true }),
  });
  // 普通 HTML 表格也可以从文字旁开始拖选。
  const model = usageRow.getByRole('cell', { name: 'deepseek-fixture-model', exact: true });
  await model.scrollIntoViewIfNeeded();
  const textBounds = await model.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const { left, right, top } = range.getBoundingClientRect();
    return { left, right, y: top - 3 };
  });
  await page.mouse.move(textBounds.right + 4, textBounds.y);
  await expect(model).toHaveCSS('cursor', 'text');
  await page.mouse.down();
  await page.mouse.move(textBounds.left - 1, textBounds.y, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString().trim()))
    .toBe('deepseek-fixture-model');
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await expect(usageRow.getByRole('cell', { name: '职位分析', exact: true })).toBeVisible();
  // 网关转发 DeepSeek 模型时，供应商仍是实际请求的网关。
  await expect(usageRow.getByRole('cell', { name: 'api.example.test', exact: true })).toBeVisible();
  await expect(usageRow.locator('img')).toHaveCount(0);
  const brand = page.getByRole('cell', { name: 'DeepSeek', exact: true });
  await expect(brand.locator('img')).toHaveAttribute('src', '/assets/model-providers/deepseek.svg');
  await expect
    .poll(() => brand.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  await expect(usageRow.getByRole('cell', { name: 'JobHunter', exact: true })).toHaveCount(0);
  await expect(page.getByRole('cell', { name: '50 tok/s', exact: true }).first()).toBeVisible();
  await expect(page.getByText('79.6%', { exact: true })).toBeVisible();
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(20);
  const tabs = page.getByRole('navigation', { name: '统计明细' });
  const reportRequests: string[] = [];
  page.on('request', (request) => {
    if (request.headers().rsc === '1' && new URL(request.url()).pathname === '/tasks')
      reportRequests.push(request.url());
  });
  await tabs.getByRole('link', { name: '供应商', exact: true }).click();
  await expect(
    page
      .getByRole('table', { name: '供应商用量汇总' })
      .getByRole('cell', { name: 'DeepSeek', exact: true })
      .locator('img'),
  ).toBeVisible();
  await tabs.getByRole('link', { name: '请求日志', exact: true }).click();
  // 两个视图共用筛选控件；等待日志视图真正提交，不能用旧页面仍可见的下拉框代替导航完成。
  await expect(tabs.getByRole('link', { name: '请求日志', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(reportRequests).toEqual([]);
  await expect(page.getByRole('combobox', { name: '时间范围' })).toBeVisible();
  const scope = page.getByRole('combobox', { name: '供应商 / 模型' });
  await expect(scope).toHaveText('供应商 / 模型');
  await scope.click();
  // 宽屏默认展开全部供应商和全部模型，提示文案不能成为一级选项。
  const providers = page.getByRole('listbox', { name: '供应商 / 模型', exact: true });
  const allProviders = providers.getByRole('option', { name: '全部供应商', exact: true });
  const example = providers.getByRole('option', { name: 'api.example.test', exact: true });
  const globalModels = page.getByRole('listbox', { name: '供应商 / 模型：全部供应商' });
  const clear = globalModels.getByRole('option', { name: '全部模型', exact: true });
  await expect(providers.getByRole('option')).toHaveText([
    '全部供应商',
    'api.deepseek.com',
    'api.example.test',
  ]);
  await expect(allProviders).toHaveAttribute('aria-selected', 'true');
  await expect(clear).toHaveAttribute('aria-selected', 'true');
  await expect(clear).toBeFocused();
  // 子面板被替换时焦点移回正在浏览的父项，勾选标记仍指向原筛选。
  await example.hover();
  const models = page.getByRole('listbox', { name: '供应商 / 模型：api.example.test' });
  await expect(models.getByRole('option', { name: 'usage-fixture-model' })).toBeVisible();
  await expect(models.getByRole('option', { name: 'unknown-cost-fixture' })).toHaveCount(0);
  await expect(example).toBeFocused();
  await expect(example).toHaveAttribute('aria-selected', 'false');
  await expect(allProviders).toHaveAttribute('aria-selected', 'true');
  expect(reportRequests).toEqual([]);
  const allModels = models.getByRole('option', { name: '全部模型', exact: true });
  await allModels.click();
  await expect(page).toHaveURL(/provider=api.example.test/);
  await expect(scope).toHaveText('api.example.test / 全部模型');
  await scope.click();
  await expect(allModels).toBeFocused();
  const providerUrl = page.url();
  await allProviders.click();
  await expect(clear).toBeVisible();
  await expect(example).toHaveAttribute('aria-selected', 'true');
  await expect(allProviders).toHaveAttribute('aria-selected', 'false');
  await expect(scope).toHaveText('api.example.test / 全部模型');
  await expect(page).toHaveURL(providerUrl);
  const selectedModel = globalModels.getByRole('option', {
    name: 'usage-fixture-model',
    exact: true,
  });
  await selectedModel.click();
  await expect(page).toHaveURL(/model=usage-fixture-model/);
  expect(new URL(page.url()).searchParams.get('provider')).toBe('');
  await expect(scope).toHaveText('全部供应商 / usage-fixture-model');
  await page.getByRole('button', { name: '更多指标' }).click();
  await expect(
    page.locator('#usage-extra-metrics').getByText('输出', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: '更多指标' }).click();
  await page.getByRole('button', { name: '成本', exact: true }).click();
  await expect(page.getByRole('button', { name: '成本', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const documentTimeOrigin = await page.evaluate(() => performance.timeOrigin);
  await page.getByRole('link', { name: '下一页', exact: true }).click();
  await expect(page).toHaveURL(/usagePage=2/);
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(8);
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentTimeOrigin);
  await expect(page.getByRole('button', { name: '成本', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByText('$0.08', { exact: true })).toBeVisible();
  await page
    .getByRole('navigation', { name: '统计明细' })
    .getByRole('link', { name: '模型', exact: true })
    .click();
  await expect(page).toHaveURL(/[?&]view=models(?:&|$)/);
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(1);
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentTimeOrigin);
  await page
    .getByRole('navigation', { name: '统计明细' })
    .getByRole('link', { name: '供应商', exact: true })
    .click();
  await expect(page.getByRole('cell', { name: 'api.example.test', exact: true })).toBeVisible();
  await expect(page.getByRole('columnheader')).toHaveText([
    '供应商',
    '请求数',
    'Tokens',
    '成本',
    '缓存命中率',
    '成功率',
    '速度 ?',
    '首字 ?',
  ]);
  await expect(page.getByRole('combobox', { name: '状态码' })).toHaveCount(0);
  await page
    .getByRole('navigation', { name: '统计明细' })
    .getByRole('link', { name: '请求日志', exact: true })
    .click();
  await page.setViewportSize({ width: 1600, height: 1000 });
  // 确认客户端下拉框完成 hydration 后截图，避免截图的 caret 样式干扰首屏 hydration。
  await page.getByRole('combobox', { name: '状态码' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('usage-desktop.png'), fullPage: true });
  await page.getByRole('button', { name: '用量设置', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: '用量设置' });
  await drawer.getByRole('combobox', { name: '趋势图样式' }).click();
  await page.getByRole('option', { name: '曲线面积图' }).click();
  await expect(page.locator('svg[aria-label="曲线面积图"]')).toBeVisible();
  await expect(drawer.getByRole('checkbox', { name: '总耗时' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  const columns = page.getByRole('button', { name: '请求日志的列' });
  await columns.hover();
  await expect(columns.getByRole('tooltip')).toHaveCSS('opacity', '1');
  await expect(columns).not.toHaveAttribute('title');
  await columns.click();
  await expect(columns.getByRole('tooltip')).toHaveCount(0);
  await page.getByRole('checkbox', { name: '总耗时' }).check();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('columnheader', { name: '总耗时', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '用量设置', exact: true }).click();
  await page.getByRole('combobox', { name: '币种', exact: true }).click();
  await page.getByRole('option', { name: 'CNY · 人民币', exact: true }).click();
  await page.getByRole('button', { name: '关闭用量设置' }).click();
  await expect(page).toHaveURL(/currency=CNY/);
  await scope.click();
  await expect(selectedModel).toBeFocused();
  await expect(allProviders).toHaveAttribute('aria-selected', 'true');
  await clear.click();
  await expect(page).toHaveURL(/[?&]model=(?:&|$)/);
  await expect(scope).toHaveText('供应商 / 模型');
  await page
    .getByRole('navigation', { name: '统计明细' })
    .getByRole('link', { name: '请求日志', exact: true })
    .click();
  await expect(
    page.getByRole('cell', { name: 'deepseek-fixture-model', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('cell', { name: '321', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: '¥0.0120', exact: true })).toBeVisible();
});

test.describe('窄屏用量级联', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 640 } });

  test('点全部供应商只展开模型，点全部模型才清空两项并恢复默认一级', async ({ page }) => {
    await page.goto(
      '/tasks?tab=usage&range=24h&provider=api.example.test&model=usage-fixture-model&usagePage=2',
    );
    await page.getByRole('button', { name: '暂停自动刷新' }).tap();
    const initial = page.url();
    const scope = page.getByRole('combobox', { name: '供应商 / 模型' });
    const panel = page.getByRole('listbox');
    const allProviders = panel.getByRole('option', { name: '全部供应商', exact: true });
    await scope.tap();
    await panel.getByRole('option', { name: /^返回/ }).tap();
    await expect(panel.getByRole('option', { name: 'api.example.test' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await allProviders.tap();
    const clear = panel.getByRole('option', { name: '全部模型', exact: true });
    await expect(clear).toBeVisible();
    await expect(scope).toHaveText('api.example.test / usage-fixture-model');
    await expect(page).toHaveURL(initial);
    await clear.tap();
    await expect(page).toHaveURL(/[?&]usagePage=1(?:&|$)/);
    expect(Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject({
      range: '24h',
      provider: '',
      model: '',
    });
    await expect(scope).toHaveText('供应商 / 模型');
    await scope.tap();
    await expect(panel).toHaveCount(1);
    await expect(allProviders).toHaveAttribute('aria-selected', 'true');
    await expect(panel.getByRole('option').first()).toHaveText('全部供应商');
    await expect(panel.getByRole('option', { name: '供应商 / 模型' })).toHaveCount(0);
    await expect(clear).toHaveCount(0);
  });

  test('触屏可返回和取消，切换供应商后仅选定模型时重置分页', async ({ page }) => {
    await page.goto(
      '/tasks?tab=usage&range=24h&provider=api.example.test&model=usage-fixture-model&usagePage=2',
    );
    await page.getByRole('button', { name: '暂停自动刷新' }).tap();
    const initial = page.url();
    const scope = page.getByRole('combobox', { name: '供应商 / 模型' });
    const panel = page.getByRole('listbox');
    const back = panel.getByRole('option', { name: /^返回/ });
    const selected = panel.getByRole('option', { name: 'usage-fixture-model', exact: true });
    await scope.tap();
    await expect(panel).toHaveCount(1);
    await expect(selected).toBeFocused();
    await back.tap();
    const provider = panel.getByRole('option', { name: 'api.deepseek.com', exact: true });
    await provider.tap();
    await expect(panel).toHaveCount(1);
    await expect(panel).toBeInViewport({ ratio: 1 });
    await expect(selected).toHaveCount(0);
    await expect(panel.getByRole('option', { name: '全部模型' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(scope).toBeFocused();
    await expect(page).toHaveURL(initial);
    await scope.tap();
    await expect(selected).toBeFocused();
    await back.tap();
    await provider.tap();
    await panel.getByRole('option', { name: 'unknown-cost-fixture', exact: true }).tap();
    await expect(page).toHaveURL(/model=unknown-cost-fixture/);
    expect(Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject({
      range: '24h',
      provider: 'api.deepseek.com',
      usagePage: '1',
    });
    await expect(scope).toHaveText('api.deepseek.com / unknown-cost-fixture');
    const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(pageWidth).toBeLessThanOrEqual(320);
  });
});

test('用量设置打开时锁定背景滚动，关闭后恢复焦点和滚动', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/tasks?tab=usage');
  const trigger = page.getByRole('button', { name: '用量设置', exact: true });
  await trigger.click();
  const drawer = page.getByRole('dialog', { name: '用量设置' });
  await expect(drawer).toBeVisible();
  const root = page.locator('html');
  await expect(root).toHaveCSS('overflow-y', 'hidden');
  const position = await page.evaluate(() => window.scrollY);
  await page.mouse.move(120, 350);
  await page.mouse.wheel(0, 500);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(position);
  await page.mouse.wheel(0, 500);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(position);
});

test('窄屏用量设置完整显示币种和图表样式', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/tasks?tab=usage&currency=CNY&chart=area');
  await page.getByRole('button', { name: '用量设置', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: '用量设置' });
  await expect(drawer).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  for (const name of ['币种', '趋势图样式']) {
    const label = drawer.getByRole('combobox', { name }).locator(':scope > span').first();
    await expect(label).toBeVisible();
    expect(await label.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  }
});

test('display currency converts all costs without hiding requests or changing Tokens', async ({
  page,
}) => {
  await page.goto('/tasks?tab=usage');
  const requests = page.getByRole('button', { name: '请求数', exact: true }).locator('strong');
  const tokens = page.getByRole('button', { name: 'Tokens', exact: true }).locator('strong');
  const requestText = await requests.innerText();
  const tokenText = await tokens.innerText();
  await page.getByRole('button', { name: '成本', exact: true }).click();
  await page.getByRole('button', { name: '用量设置', exact: true }).click();
  await page.getByRole('combobox', { name: '币种', exact: true }).click();
  await page.getByRole('option', { name: 'CNY · 人民币', exact: true }).click();
  await page.getByRole('button', { name: '关闭用量设置' }).click();
  await expect(page.getByText('¥0.62', { exact: true })).toBeVisible();
  await expect(requests).toHaveText(requestText);
  await expect(tokens).toHaveText(tokenText);
  await expect(page.getByRole('heading', { name: '成本 · 按小时' })).toBeVisible();
  await expect(
    page.getByRole('cell', { name: 'deepseek-fixture-model', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('cell', { name: 'usage-fixture-model', exact: true }).first(),
  ).toBeVisible();
});

test('usage is readable on mobile and chart data supports keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tasks?tab=usage');
  // 当天的小时桶只生成到当前时间，凌晨同样应当可以聚焦。
  const bar = page.getByRole('region', { name: '使用趋势' }).getByRole('button').first();
  await bar.focus();
  await expect(bar).toBeFocused();
  await page.getByRole('combobox', { name: '状态码' }).click();
  await page.getByRole('option', { name: '200', exact: true }).click();
  await expect(page).toHaveURL(/statusCode=200/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '../../var/research/usage-mobile.png', fullPage: true });
  await page.getByRole('link', { name: '任务与Agent', exact: true }).click();
  await expect(page.getByRole('heading', { name: '后台任务', exact: true })).toBeVisible();
});

test('drills into a bucket and manages an unused gateway price on its own tab', async ({
  page,
}) => {
  await page.goto('/tasks?tab=usage&model=usage-fixture-model');
  await page.getByRole('button', { name: '缓存命中率', exact: true }).click();
  const chart = page.getByRole('region', { name: '使用趋势' });
  await chart
    .getByRole('button', { name: /缓存命中率 .*%/ })
    .first()
    .click();
  await expect(page).toHaveURL(/bucket=\d+/);
  await expect(page.getByRole('button', { name: /清除时段/ })).toBeVisible();
  await expect(page.getByRole('combobox', { name: '供应商 / 模型', exact: true })).toContainText(
    'usage-fixture-model',
  );
  await page.getByRole('button', { name: /清除时段/ }).click();
  await page.getByRole('button', { name: '用量设置', exact: true }).click();
  await page.getByRole('link', { name: '管理定价' }).click();
  await expect(page).toHaveURL(/tab=pricing/);
  await page.reload();
  await expect(page.getByRole('link', { name: '模型定价' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const prices = page.getByRole('table', { name: '模型定价' });
  await expect(prices.getByRole('columnheader')).toHaveText([
    '模型',
    '币种',
    '新增输入',
    '输出',
    '缓存命中',
    '缓存写入',
    '操作',
  ]);
  await page.screenshot({ path: '../../var/research/model-pricing.png', animations: 'disabled' });
  await page.getByRole('searchbox').fill('dashscope.aliyuncs.com qwen3.8-max');
  await expect(prices.getByRole('row', { name: /qwen3\.8-max/ }).getByRole('cell')).toHaveText([
    'CNY',
    '12',
    '36',
    '1.5',
    '15',
    '',
  ]);
  await page.getByRole('searchbox').fill('');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: '新增定价' }).click();
  await page.getByLabel('供应商主机').fill('unused.example.test');
  await page.getByLabel('模型', { exact: true }).fill('unused-fixture');
  const currency = page.getByRole('combobox', { name: '计价币种' });
  await expect(currency).toHaveAttribute('data-authored-select-trigger', 'true');
  await expect(currency).toHaveText('USD');
  await currency.click();
  await page.getByRole('option', { name: 'CNY', exact: true }).click();
  await expect(currency).toHaveText('CNY');
  await expect(page.locator('fieldset [data-number-field]')).toHaveCount(5);
  const inputPrice = page.getByRole('spinbutton', { name: '新增输入', exact: true });
  await inputPrice.fill('0');
  await expect(page.getByRole('button', { name: '减少新增输入' })).toBeDisabled();
  await page.getByRole('button', { name: '增加新增输入' }).click();
  await expect(inputPrice).toHaveValue('1');
  await page.getByRole('button', { name: '减少新增输入' }).click();
  await expect(inputPrice).toHaveValue('0');
  await page.getByLabel('输出', { exact: true }).fill('2.257891');
  await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 390);
  await page.getByRole('button', { name: '保存' }).click();
  await page.getByRole('searchbox').fill('unused.example.test');
  const row = prices.getByRole('row', { name: /unused-fixture/ });
  await expect(row.getByRole('cell')).toHaveText(['CNY', '0', '2.2579', '—', '—', '']);
  for (const cell of await prices.locator('th, td').all()) {
    await expect(cell).toHaveCSS('text-align', 'start');
  }
  await expect(row.getByRole('cell').last().locator('div')).toHaveCSS(
    'justify-content',
    'flex-start',
  );
  await row.getByRole('button', { name: /编辑/ }).click();
  await expect(currency).toBeDisabled();
  await expect(currency).toHaveText('CNY');
  await expect(inputPrice).toHaveValue('0');
  await expect(page.getByLabel('输出', { exact: true })).toHaveValue('2.257891');
  await page.getByRole('button', { name: '恢复默认定价' }).click();
  await expect(page.getByText('没有匹配的定价')).toBeVisible();
  await expect(page.getByRole('searchbox')).toHaveValue('unused.example.test');
  await page.goBack();
  await expect(page.getByRole('combobox', { name: '供应商 / 模型' })).toContainText(
    'usage-fixture-model',
  );
});

test('窄屏定价编辑从标题开始，取消后恢复操作行、横向位置和焦点', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/tasks?tab=pricing&pricePage=2');
  const table = page.getByRole('table', { name: '模型定价' });
  const edit = table.getByRole('button', { name: /^编辑/ }).nth(12);
  await edit.evaluate((element) => {
    element.scrollIntoView({ block: 'center', inline: 'end' });
  });
  const origin = await edit.boundingBox();
  if (!origin) throw new Error('未显示定价操作列');
  await edit.click();
  const title = page.getByRole('heading', { name: '编辑定价' });
  await expect(title).toBeFocused();
  await expect(title).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await expect(edit).toBeFocused();
  await expect(edit).toBeInViewport({ ratio: 1 });
  expect((await edit.boundingBox())?.x).toBeCloseTo(origin.x, 0);
  expect((await edit.boundingBox())?.y).toBeCloseTo(origin.y, 0);
  await expect(page).toHaveURL(/pricePage=2/);

  const add = page.getByRole('button', { name: '新增定价' });
  await add.click();
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByLabel('供应商主机')).toBeFocused();
  await page.getByLabel('供应商主机').fill('pricing.test');
  await page.getByLabel('模型', { exact: true }).fill('fixture');
  await page.getByRole('button', { name: '保存' }).click();
  const error = page.getByRole('alert').filter({ hasText: '请至少填写一项单价' });
  await expect(error).toBeFocused();
  await expect(error).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await expect(add).toBeFocused();
});

test('paginates the price catalog and deletes the selected quote across reloads', async ({
  page,
}) => {
  await page.goto('/tasks?tab=pricing');
  const table = page.getByRole('table', { name: '模型定价' });
  const rows = table.locator('tbody tr');
  const pager = page.getByRole('navigation', { name: '模型定价分页' });
  await expect(rows).toHaveCount(20);
  const reads: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (
      request.method() === 'GET' &&
      (url.pathname === '/tasks' || url.pathname === '/api/settings/pricing')
    )
      reads.push(url.pathname);
  });
  const first = await rows.first().getByRole('rowheader').innerText();
  await pager.getByRole('link', { name: '2', exact: true }).click();
  await expect(pager.getByRole('link', { name: '2', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(rows.first().getByRole('rowheader')).not.toHaveText(first);
  await pager.getByRole('combobox').click();
  await page.getByRole('option', { name: '10 条/页', exact: true }).click();
  await expect(rows).toHaveCount(10);
  await expect(rows.first().getByRole('rowheader')).toHaveText(first);
  expect(reads).toEqual([]);
  await page.goBack();
  await expect(rows).toHaveCount(20);
  await expect(rows.first().getByRole('rowheader')).not.toHaveText(first);
  const model = await rows.first().getByRole('rowheader').innerText();
  const currency = await rows.first().getByRole('cell').first().innerText();
  await rows.first().getByRole('button', { name: /^编辑/ }).click();
  const host = await page.getByLabel('供应商主机').inputValue();
  await page.getByRole('button', { name: '取消', exact: true }).click();
  const remove = page.getByRole('button', {
    name: `删除 ${model}（${host}，${currency}）`,
    exact: true,
  });
  await page.getByRole('searchbox').fill(host + ' ' + model);
  await expect(pager.getByRole('link', { name: '1', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  page.once('dialog', (dialog) => void dialog.dismiss());
  await remove.click();
  await expect(remove).toBeVisible();
  page.once('dialog', (dialog) => void dialog.accept());
  await remove.click();
  await expect(remove).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('searchbox')).toHaveValue(host + ' ' + model);
  await expect(page.getByText('正在加载定价…')).toHaveCount(0);
  await expect(remove).toHaveCount(0);
});

test('unknown costs break the area while empty hours remain zero', async ({ page }) => {
  await page.goto('/tasks?tab=usage&model=unknown-cost-fixture&chart=area&range=24h');
  await page.getByRole('button', { name: '成本', exact: true }).click();
  const chart = page.getByRole('region', { name: '使用趋势' });
  const unknown = chart.getByRole('button', { name: /成本 —$/ });
  await expect(unknown).toHaveCount(1);
  await unknown.focus();
  await expect(chart.getByText('—', { exact: true })).toBeVisible();
  await expect(chart.getByRole('button', { name: /成本 [$]0[.]0000$/ }).first()).toBeVisible();
  await expect(unknown.locator('span')).toHaveCount(0);
  // 缺价样本是当前小时的最后一个桶。路径必须止于它之前的桶。
  const path = await chart.locator('path[fill="none"]').last().getAttribute('d');
  const lastX = Number(path?.split(' ').at(-2));
  const count = await chart.getByRole('button').count();
  expect(lastX).toBeLessThan((1000 * (count - 1)) / count);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '用量设置', exact: true }).click();
  await page.getByRole('combobox', { name: '趋势图样式' }).click();
  await page.getByRole('option', { name: '柱形图' }).click();
  await page.keyboard.press('Escape');
  await page.goto('/tasks?tab=usage');
  await expect(page.locator('svg[aria-label="曲线面积图"]')).toHaveCount(0);
});
test('remembers metric and currency across filtered usage and task views', async ({ page }) => {
  await page.goto('/tasks?tab=usage&range=30d&model=missing-fixture');
  const scope = page.getByRole('combobox', { name: '供应商 / 模型' });
  await expect(scope).toHaveText('missing-fixture');
  await scope.click();
  // 当前时间段没有记录的模型仍可从原分组找到，不能被提升为供应商。
  const providers = page.getByRole('listbox', { name: '供应商 / 模型', exact: true });
  const models = page.getByRole('listbox', { name: '供应商 / 模型：全部供应商' });
  await expect(models.getByRole('option', { name: 'missing-fixture' })).toBeFocused();
  await expect(providers.getByRole('option', { name: 'missing-fixture' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  const tabs = page.getByRole('navigation', { name: '任务视图' });
  await expect(tabs.getByRole('link', { name: '用量统计', exact: true })).toHaveText('用量统计');
  await page.getByRole('button', { name: '请求数', exact: true }).click();
  await page.getByRole('button', { name: '用量设置', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: '用量设置' });
  await expect(drawer).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath('usage-settings.png'),
    animations: 'disabled',
  });
  await drawer.getByRole('combobox', { name: '币种', exact: true }).click();
  await page.getByRole('option', { name: 'CNY · 人民币' }).click();
  await expect(drawer.getByRole('button', { name: '今日用量摘要' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await tabs.getByRole('link', { name: '任务与Agent' }).click();
  await expect(tabs.getByRole('link', { name: '用量统计', exact: true })).toHaveText('用量统计');
  await tabs.getByRole('link', { name: '用量统计', exact: true }).click();
  await expect(page.getByRole('button', { name: '请求数', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: '用量设置', exact: true }).click();
  await expect(
    drawer.getByRole('combobox', { name: '币种', exact: true }).locator(':scope > span').first(),
  ).toHaveText('CNY · 人民币');
});
