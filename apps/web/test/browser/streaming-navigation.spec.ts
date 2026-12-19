import { expect, test } from '@playwright/test';

test.describe('导航脚本未执行', () => {
  test.use({ javaScriptEnabled: false });

  test('键盘可通过主导航的原生链接进入职位页', async ({ page }) => {
    await page.goto('/extensions');
    const jobs = page
      .getByRole('navigation', { name: '主导航' })
      .getByRole('link', { name: '职位' });
    const [response] = await Promise.all([
      page.waitForResponse(
        (res) => res.request().isNavigationRequest() && new URL(res.url()).pathname === '/jobs',
      ),
      jobs.press('Enter'),
    ]);
    expect(response.ok()).toBe(true);
    await expect(page).toHaveURL(/\/jobs$/);
    // 即使没有执行替换占位的脚本，就绪的列表也应随首份文档显示。
    await expect(page.getByRole('table', { name: '可投递职位列表' })).toBeVisible();
    await expect(page.getByRole('link', { name: '查看职位详情：AI 产品实习生' })).toBeVisible();
  });
});

test('主导航保留原生地址，修饰键在新标签打开职位而不替换当前页', async ({ page, context }) => {
  await page.goto('/extensions');
  const jobs = page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '职位' });
  await expect(jobs).toHaveAttribute('href', '/jobs');
  const [tab] = await Promise.all([
    context.waitForEvent('page'),
    jobs.click({ modifiers: ['ControlOrMeta'] }),
  ]);
  await expect(tab.getByRole('heading', { name: '职位列表' })).toBeVisible();
  await expect(page).toHaveURL(/\/extensions$/);
  await tab.close();
});

test('主导航悬停时预热目标路由', async ({ page }) => {
  await page.goto('/jobs');
  const sources = page
    .getByRole('navigation', { name: '主导航' })
    .getByRole('link', { name: '来源', exact: true });
  const [response] = await Promise.all([
    page.waitForResponse((res) => {
      const request = res.request();
      return new URL(res.url()).pathname === '/sources' && request.headers().rsc === '1';
    }),
    sources.hover(),
  ]);
  expect(response.ok()).toBe(true);
});

test('常用菜单快速返回复用页面结果，到期后重新读取', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/jobs');
  const now = new Date();
  // 固定浏览器时钟，让开发环境的首次编译不消耗测试中的缓存有效期。
  await page.clock.setFixedTime(now);
  const mainNav = page.getByRole('navigation', { name: '主导航' });
  const targets = [
    ['/', page.locator('#snapshot-title')],
    ['/sources', page.locator('[data-source-list]')],
    ['/tasks', page.locator('[data-task-table]')],
    ['/extensions', page.getByRole('list', { name: '已安装扩展' })],
  ] as const;
  const requests = new Map<string, number>();
  page.on('request', (request) => {
    if (request.headers().rsc !== '1') return;
    const path = new URL(request.url()).pathname;
    requests.set(path, (requests.get(path) ?? 0) + 1);
  });
  for (const visit of ['first', 'return', 'expired']) {
    if (visit === 'expired') await page.clock.setFixedTime(new Date(now.getTime() + 6_000));
    for (const [path, content] of targets) {
      const before = requests.get(path) ?? 0;
      await mainNav.locator(`a[href="${path}"]:visible`).click();
      await expect(content).toBeVisible();
      if (visit === 'return') expect(requests.get(path)).toBe(before);
      else expect(requests.get(path)).toBeGreaterThan(before);
    }
  }
});

test('职位列表不等待收起的筛选器，展开后保留未提交条件', async ({ page }) => {
  await page.goto('/jobs');
  await expect(page.getByRole('table', { name: '可投递职位列表' })).toBeVisible();
  const form = page.locator('[data-job-filters]');
  await expect(form).toHaveCount(0);
  const summary = page.getByText('筛选职位', { exact: true });
  await summary.click();
  const keyword = form.getByRole('textbox', { name: '关键词' });
  await keyword.fill('大模型');
  await summary.click();
  await expect(keyword).toBeHidden();
  await summary.click();
  await expect(keyword).toHaveValue('大模型');
  // 同一职位筛选后仍在列表里，详情链接必须改用本次查询的返回地址。
  const detail = page.getByRole('link', { name: '查看职位详情：大模型应用实习生' });
  await expect(detail).toBeVisible();
  await form.getByRole('button', { name: '搜索' }).click();
  await expect(page).toHaveURL((url) => url.searchParams.get('q') === '大模型');
  const url = new URL(page.url());
  await expect
    .poll(() =>
      detail.evaluate((link) =>
        new URL((link as HTMLAnchorElement).href).searchParams.get('returnTo'),
      ),
    )
    .toBe(url.pathname + url.search);
  await expect(keyword).toHaveValue('大模型');
});

test('站内链接默认显示等待反馈，未定制的页面使用全局占位', async ({ page }) => {
  const release = Promise.withResolvers<undefined>();
  // 1、分开卡住导航响应和目标数据，分别验证链接反馈与根级占位。
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/jobs');
  await expect(page.getByRole('heading', { name: '职位列表' })).toBeVisible();
  const mainNav = page.getByRole('navigation', { name: '主导航' });
  const current = mainNav.getByRole('link', { name: '职位', exact: true });
  const target = mainNav.getByRole('link', { name: '扩展', exact: true });
  const pending = target.locator('[data-navigation-pending]');
  await page.setExtraHTTPHeaders({ 'x-jobhunter-test-delay-section': 'extensions' });
  await page.route('**/extensions?*', async (route) => {
    if (route.request().headers().rsc === '1') await release.promise;
    await route.continue();
  });

  try {
    await target.click();
    await expect(pending).toBeAttached();
    await expect(current).toHaveAttribute('aria-current', 'page');
    await expect(target).not.toHaveAttribute('aria-current', 'page');
  } finally {
    release.resolve(undefined);
  }

  // 2、占位展示期间导航仍可操作；内容到达后不残留等待状态。
  await expect(page.getByRole('status', { name: '正在加载页面' })).toBeVisible();
  await expect(mainNav).toBeVisible();
  await expect(page.getByRole('heading', { name: '扩展', exact: true })).toBeVisible();
  await expect(target).toHaveAttribute('aria-current', 'page');
  await expect(pending).toHaveCount(0);
  await expect(page.getByRole('status', { name: '正在加载页面' })).toHaveCount(0);
  await page.goBack();
  await expect(current).toHaveAttribute('aria-current', 'page');
});

for (const delayed of ['dashboard-calendar', 'dashboard-overview']) {
  test(`工作台在 ${delayed} 等待时显示外框及另一数据区`, async ({ page }) => {
    // 1、从职位页点击导航，分别延迟日历和概览，验证真实路由切换顺序。
    await page.goto('/jobs');
    await page.setExtraHTTPHeaders({ 'x-jobhunter-test-delay-section': delayed });
    await page
      .getByRole('navigation', { name: '主导航' })
      .getByRole('link', { name: '工作台' })
      .click();
    await expect(page.locator('#dashboard-title')).toBeVisible();
    const calendar = page.getByRole('region', { name: '日程' });
    const overview = page.getByRole('heading', { name: '工作台概览' });
    const delayingCalendar = delayed === 'dashboard-calendar';
    await expect(delayingCalendar ? overview : calendar).toBeVisible();
    await expect(
      page.getByRole('status', { name: delayingCalendar ? '正在加载日程' : '正在加载工作台概览' }),
    ).toBeVisible();
    await expect(delayingCalendar ? calendar : overview).toBeVisible();
  });
}

test('job list and detail show the target before delayed data', async ({ page }) => {
  await page.goto('/');
  const origin = await page.evaluate(() => performance.timeOrigin);
  await page.setExtraHTTPHeaders({ 'x-jobhunter-test-delay-section': 'jobs' });
  await page
    .getByRole('navigation', { name: '主导航' })
    .getByRole('link', { name: '职位' })
    .click();
  await expect(page.getByRole('status', { name: '正在加载职位列表' })).toBeVisible({
    timeout: 45_000,
  });
  await expect(page.getByRole('heading', { name: '职位列表' })).toBeVisible();
  const detail = page.getByRole('link', { name: '查看职位详情：AI 产品实习生' });
  await expect(detail).toHaveCount(0);
  await expect(detail).toBeVisible();

  await page.setExtraHTTPHeaders({ 'x-jobhunter-test-delay-section': 'job-detail' });
  await detail.click();
  await expect(page.getByRole('status', { name: '正在加载职位详情' })).toBeVisible({
    timeout: 45_000,
  });
  await expect(page.getByRole('heading', { name: '职位详情', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '职位描述' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'AI 产品实习生' })).toBeVisible();
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(origin);
});

test('usage tab becomes current before the delayed report is shown', async ({ page }) => {
  await page.goto('/tasks');
  await expect(page.getByRole('heading', { name: '后台任务' })).toBeVisible();
  await page.setExtraHTTPHeaders({ 'x-jobhunter-test-delay-section': 'usage' });
  const tabs = page.getByRole('navigation', { name: '任务视图' });
  await tabs.getByRole('link', { name: '用量统计' }).click();
  await expect(page.getByRole('status', { name: '正在加载用量统计' })).toBeVisible({
    timeout: 45_000,
  });
  await expect(tabs.getByRole('link', { name: '用量统计' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('heading', { name: '后台任务' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '成本', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '成本', exact: true })).toBeVisible();
});

test('settings preferences are usable before the delayed mailbox arrives', async ({ page }) => {
  // 流式交互检查不混入 Next 开发模式首次编译：先加载真实页面，再施加邮箱延迟。
  await page.goto('/settings');
  await expect(page.getByRole('button', { name: '保存设置', exact: true })).toBeDisabled();
  await page.goto('/jobs');
  await page.setExtraHTTPHeaders({ 'x-jobhunter-test-delay-section': 'mailbox' });
  const nav = page.getByRole('navigation', { name: '主导航' });
  await nav.getByRole('link', { name: '设置', exact: true }).click();
  await expect(page.getByRole('status', { name: '正在加载邮箱连接' })).toBeVisible({
    timeout: 45_000,
  });
  await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
  await page.getByLabel('记住筛选条件').click();
  await expect(page.getByRole('button', { name: '保存设置', exact: true })).toBeEnabled();
  const mailbox = page.getByRole('button', { name: '添加邮箱连接' });
  await expect(mailbox).toHaveCount(0);
  await expect(mailbox).toBeVisible();
});

test('settings navigation prewarms the save route without waiting for the read', async ({
  page,
}) => {
  const allowWarmupResponse = Promise.withResolvers<undefined>();
  const requests: string[] = [];
  await page.route(
    (url) => url.pathname === '/api/settings',
    async (route) => {
      const request = route.request();
      requests.push(request.method());
      if (new URL(request.url()).searchParams.get('warmup') !== '1') return route.continue();
      // 1、调用真实路由，但将预热响应留在代理端，验证表单不依赖该响应。
      const response = await route.fetch();
      await allowWarmupResponse.promise;
      await route.fulfill({ response });
    },
  );
  await page.goto('/jobs');
  const warmup = page.waitForRequest((request) => request.url().endsWith('/api/settings?warmup=1'));
  try {
    await page
      .getByRole('navigation', { name: '主导航' })
      .getByRole('link', { name: '设置', exact: true })
      .click();
    const request = await warmup;
    const save = page.getByRole('button', { name: '保存设置', exact: true });
    await page.getByLabel('记住筛选条件').click();
    await expect(save).toBeEnabled();
    expect(requests).toEqual(['GET']);

    // 2、预热仍未返回时提交，真实 PATCH 必须独立完成。
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/settings') && response.request().method() === 'PATCH',
    );
    await save.click();
    expect((await saved).ok()).toBe(true);
    expect(requests).toEqual(['GET', 'PATCH']);
    allowWarmupResponse.resolve(undefined);
    expect((await request.response())?.status()).toBe(204);
  } finally {
    allowWarmupResponse.resolve(undefined);
  }
});
