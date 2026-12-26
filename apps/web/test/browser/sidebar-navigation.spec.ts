import { expect, test } from '@playwright/test';

test('窄屏滚动时吸顶品牌栏遮住下方正文，不与列表文字重叠', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/sources');
  const header = page.getByRole('banner');
  await page.mouse.move(160, 300);
  await page.mouse.wheel(0, 230);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await expect(header).toHaveCSS('top', '0px');
  await expect(header).toHaveCSS('background-color', 'rgb(255, 255, 255)');
});

test('启动期间的侧栏和勾选操作只生效一次，水合后直接处理新点击', async ({ page }) => {
  // 阻塞根布局的客户端代码，保留可见的服务端正文，不依赖固定的加载时长。
  const release = Promise.withResolvers<undefined>();
  let held = false;
  await page.route('**/_next/static/chunks/*.js', async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    if (body.includes('function ClientStartup(')) {
      held = true;
      await release.promise;
    }
    await route.fulfill({ response, body });
  });
  const toggle = page.locator('button[aria-controls="main-navigation"]');
  const row = page.locator('tbody input[type="checkbox"]').first();
  try {
    await page.goto('/jobs', { waitUntil: 'commit' });
    await expect.poll(() => held).toBe(true);
    await page.waitForFunction(
      () => performance.getEntriesByName('jobhunter:react-dom-loaded').length === 1,
    );
    await toggle.click();
    await row.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(row).not.toBeChecked();
  } finally {
    release.resolve(undefined);
  }
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(row).toBeChecked();
  await expect(page.getByText('已选择 1 项', { exact: true })).toBeVisible();
  await row.click();
  await expect(page.getByText('已选择 0 项', { exact: true })).toBeVisible();
});

test('桌面侧栏折叠后扩展正文，保留菜单行高、键盘名称和刷新偏好', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/extensions');

  const sidebar = page.getByRole('banner');
  const brand = sidebar.getByRole('link', { name: 'JobHunter' });
  const nav = sidebar.getByRole('navigation', { name: '主导航' });
  const toggle = sidebar.getByRole('button', { name: /^(展开|收起)侧栏$/ });
  const jobs = nav.getByRole('link', { name: '职位', exact: true });
  const jobsLabel = jobs.getByText('职位', { exact: true }).first();
  const extensions = nav.getByRole('link', { name: '扩展', exact: true });
  const body = page.locator('body');

  await expect(toggle).toHaveAccessibleName('收起侧栏');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle).toHaveCSS('width', '36px');
  await expect(brand.getByText('JobHunter')).toBeVisible();
  await expect(extensions).toHaveAttribute('aria-current', 'page');
  await expect(extensions).toHaveCSS('background-color', 'rgb(237, 231, 246)');
  await expect(extensions).toHaveCSS('color', 'rgb(91, 52, 122)');
  await expect(body).toHaveCSS('padding-left', '208px');
  const expandedRow = await jobs.boundingBox();
  const expandedSidebar = await sidebar.boundingBox();
  const expandedButton = await toggle.boundingBox();
  if (!expandedRow || !expandedButton || !expandedSidebar) throw new Error('侧栏控件未渲染');
  expect(
    expandedSidebar.x + expandedSidebar.width - (expandedButton.x + expandedButton.width),
  ).toBeCloseTo(7);

  await toggle.press('Space');
  await expect(toggle).toHaveAccessibleName('展开侧栏');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(sidebar).toHaveCSS('width', '64px');
  await expect(body).toHaveCSS('padding-left', '96px');
  await expect(brand.getByText('JobHunter')).toBeHidden();
  await expect(extensions).toHaveAttribute('aria-current', 'page');
  await expect(extensions).toHaveCSS('background-color', 'rgb(237, 231, 246)');
  await expect(extensions.locator('svg')).toHaveCSS('color', 'rgb(91, 52, 122)');
  await expect(jobsLabel).toHaveCSS('opacity', '0');

  const collapsedRow = await jobs.boundingBox();
  const collapsedSidebar = await sidebar.boundingBox();
  const button = await toggle.boundingBox();
  if (!collapsedRow || !button || !collapsedSidebar) throw new Error('侧栏控件未渲染');
  expect(collapsedRow.y).toBeCloseTo(expandedRow.y);
  expect(collapsedRow.height).toBeCloseTo(expandedRow.height);
  expect(collapsedSidebar.x + collapsedSidebar.width - (button.x + button.width)).toBeCloseTo(7);

  await jobs.hover();
  await expect(jobsLabel).toHaveCSS('opacity', '1');
  const tooltip = await jobsLabel.boundingBox();
  expect(tooltip?.x).toBeGreaterThan(64);
  await page.mouse.move(500, 20);
  await expect(jobsLabel).toHaveCSS('opacity', '0');
  await toggle.press('Tab');
  await page.keyboard.press('Tab');
  await expect(jobs).toBeFocused();
  await expect(jobsLabel).toHaveCSS('opacity', '1');

  const documentTimeOrigin = await page.evaluate(() => performance.timeOrigin);
  await jobs.press('Enter');
  await expect(page).toHaveURL(/\/jobs$/);
  await expect(jobs).toHaveAttribute('aria-current', 'page');
  await expect(toggle).toHaveAccessibleName('展开侧栏');
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentTimeOrigin);

  // 拦截 React 入口，确认新标签页在导航尚未水合时也按已保存的宽度绘制。
  const beforeHydration = await page.context().newPage();
  await beforeHydration.setViewportSize({ width: 1280, height: 900 });
  await beforeHydration.route('**/_next/static/**/*.js', (route) => route.abort());
  await beforeHydration.goto('/extensions');
  await expect(beforeHydration.getByRole('banner')).toHaveCSS('width', '64px');
  await beforeHydration.close();

  await page.reload();
  await expect(sidebar).toHaveCSS('width', '64px');
  await expect(toggle).toHaveAccessibleName('展开侧栏');
  await toggle.click();
  await expect(body).toHaveCSS('padding-left', '208px');
  await page.reload();
  await expect(toggle).toHaveAccessibleName('收起侧栏');
});

test('手机底栏的更多按钮与四个主入口等高，图标和文字居中对齐', async ({ page }, testInfo) => {
  await page.goto('/extensions');
  const nav = page.getByRole('navigation', { name: '主导航' });
  const items = nav.locator(':scope > a:visible, :scope > details > summary');
  for (const width of [320, 390, 496, 600]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(items).toHaveCount(5);
    expect(await nav.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(width);
    await nav.screenshot({ path: testInfo.outputPath(`mobile-nav-${String(width)}.png`) });
    // 同时检查实际点击区域和图标位置，避免更多菜单的外层 details 拉伸按钮。
    const boxes = await items.evaluateAll((elements) =>
      elements.map((element) => {
        const { top, height } = element.getBoundingClientRect();
        const icon = element.querySelector('svg')?.getBoundingClientRect();
        if (!icon) throw new Error('底栏入口缺少图标');
        return { top, height, iconY: icon.top + icon.height / 2 };
      }),
    );
    for (const box of boxes) expect(box).toEqual(boxes[0]);
  }
});

test('平板与手机继续使用原有导航，回到桌面后恢复折叠偏好', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/extensions');
  const sidebar = page.getByRole('banner');
  const toggle = sidebar.getByRole('button', { name: /^(展开|收起)侧栏$/ });
  const nav = sidebar.getByRole('navigation', { name: '主导航' });
  await toggle.click();
  await expect(sidebar).toHaveCSS('width', '64px');

  await page.setViewportSize({ width: 768, height: 800 });
  await expect(toggle).toBeHidden();
  await expect(sidebar).toHaveCSS('position', 'sticky');
  await expect(nav.getByRole('link', { name: '职位', exact: true })).toBeVisible();
  await expect(page.locator('body')).toHaveCSS('padding-left', '0px');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(nav).toHaveCSS('position', 'fixed');
  await expect(nav.getByRole('link', { name: '扩展', exact: true })).toBeHidden();
  await nav.getByText('更多', { exact: true }).click();
  await expect(nav.getByRole('link', { name: '扩展', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: '扩展', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );

  await page.setViewportSize({ width: 1280, height: 600 });
  await expect(toggle).toHaveAccessibleName('展开侧栏');
  await expect(sidebar).toHaveCSS('width', '64px');
});
