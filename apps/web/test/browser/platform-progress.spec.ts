import { expect, test } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';

/** 平台任务归入职位来源，使用搜索词缩小到具体平台。 */
test('职位来源分组支持与四个平台关键词联合筛选', async ({ page }) => {
  await page.goto('/tasks');
  await page.getByRole('combobox', { name: '类型', exact: true }).click();
  const viewport = page.getByRole('listbox').locator('[data-radix-select-viewport]');
  await expect
    .poll(() => viewport.evaluate((element) => element.scrollHeight - element.clientHeight))
    .toBeGreaterThan(0);
  await expect(viewport).not.toHaveCSS('scrollbar-width', 'none');
  const start = await viewport.evaluate((element) => element.scrollTop);
  await viewport.hover();
  await page.mouse.wheel(0, 180);
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(start);
  await page.getByRole('option', { name: '职位来源', exact: true }).click();
  const search = page.getByRole('searchbox', { name: '搜索任务' });
  for (const name of ['BOSS', '智联', '前程无忧', '猎聘']) {
    await search.fill(name);
    await page.getByRole('button', { name: '搜索', exact: true }).click();
    await expect(page).toHaveURL(
      (url) => url.searchParams.get('type') === 'sourcing' && url.searchParams.get('q') === name,
    );
    await expect(page.getByRole('combobox', { name: '类型', exact: true })).toHaveText('职位来源');
    await expect(search).toHaveValue(name);
  }
});

/** 合成本地状态覆盖批次进度、失败保留与断线，不访问任何招聘网站。 */
test('平台进度与错误可读，断线禁用采集，窄屏和键盘保留诊断入口', async ({ page }) => {
  const progress = {
    stage: 'detail',
    total: 24,
    processed: 2,
    saved: 1,
    skipped: 3,
    requests: { list: 1, detail: 2, navigation: 0, lastIntervalMs: 12500 },
    reused: 1,
    filtered: 2,
    filterCounts: { salary: 2 },
    lastSkipReason: 'salary',
    skippedParse: { count: 1, externalJobId: 'job:123', reason: 'detail_description_format' },
    failure: null as object | null,
  };
  const state = {
    connection: { generation: 1, status: 'available' },
    batch: null,
    saved: {},
    task: {
      id: '018f0000-0000-7000-8000-000000000999',
      status: 'running',
      error: null as string | null,
      progress,
    },
  };
  let posts = 0;
  await page.route('**/api/platforms/liepin', async (route) => {
    if (route.request().method() === 'POST') posts++;
    return route.fulfill({ json: { data: state } });
  });
  await page.goto('/sources?channel=platform&provider=liepin');
  await expect(
    page
      .locator('dl div')
      .filter({ has: page.getByText('已处理', { exact: true }) })
      .locator('dd'),
  ).toContainText('/ 24');
  await expect(page.getByText('校验详情')).toBeVisible();
  await page.getByText('采集统计', { exact: true }).click();
  await expect(
    page.getByText('列表请求 1 · 详情请求 2 · 辅助导航 0 · 最近请求间隔 12.5 秒'),
  ).toBeVisible();
  await expect(
    page.getByText('复用详情 1 条 · 列表筛除 2 条 · 最近跳过原因为月薪范围'),
  ).toBeVisible();
  await expect(page.getByText('月薪范围 2 条', { exact: true })).toBeVisible();
  await expect(
    page.getByText(/缺少公司身份 3 条 · 正文解析失败 1 条（最近职位 job:123）/),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: '获取职位' })).toBeDisabled();
  state.task.status = 'failed';
  state.task.error =
    '职位数据格式或身份校验未通过，已停止请求。请保留任务编号供排查，无需反复登录。';
  progress.failure = { category: 'parse_changed', businessCode: 123, reason: 'detail_identity' };
  state.connection.status = 'unavailable';
  await page.getByText('失败诊断', { exact: true }).click();
  await expect(page.getByText('原因码：detail_identity', { exact: false })).toBeVisible({
    timeout: 10000,
  });
  await expect(
    page
      .locator('dl div')
      .filter({ has: page.getByText('已入库', { exact: true }) })
      .locator('dd'),
  ).toHaveText('1');
  await expect(page.getByText('连接不可用', { exact: true })).toBeVisible();
  await expect(page.getByText('高级连接设置', { exact: true }).locator('..')).not.toHaveAttribute(
    'open',
  );
  await page.getByRole('link', { name: '查看平台职位' }).focus();
  await expect(page.getByRole('link', { name: '查看平台职位' })).toBeFocused();
  for (const width of [1280, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    const selector = page.getByRole('combobox', { name: '招聘平台选择' });
    const panel = page.getByRole('region', { name: '猎聘', exact: true });
    const box = await selector.boundingBox();
    const body = await panel.boundingBox();
    if (!box || !body) throw new Error('招聘平台选择器或面板不可见');
    expect(box.y + box.height).toBeLessThanOrEqual(body.y);
    expect(Math.abs(box.x + box.width - body.x - body.width)).toBeLessThan(2);
    await selector.click();
    await expect(page.getByRole('option')).toHaveCount(4);
    await page.keyboard.press('Escape');
    await expect(selector).toBeFocused();
    await expect(page.getByRole('main')).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({
      path: `test-results/platform-progress-${String(width)}.png`,
      fullPage: true,
    });
  }
  state.task.status = 'cancelled';
  progress.failure = { category: 'cancelled', businessCode: null, reason: null };
  await expect(page.getByText('类别：cancelled', { exact: false })).toBeVisible({ timeout: 10000 });
  expect(posts).toBe(0);
});
