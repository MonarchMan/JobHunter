import { expect, test } from '@playwright/test';

test('switches physical sources without stacking panels on desktop and mobile', async ({
  page,
}) => {
  for (const [width, columns] of [
    [1280, 3],
    [390, 1],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/sources?pageSize=${String(columns * 30)}&pageRows=30`);
    // 分页与公司卡片在同一个流式面板中返回，不能在仅有外壳时读取链接或判断公司缺席。
    const pagination = page.getByRole('navigation', { name: '招聘来源分页' });
    await expect(pagination).toBeVisible();
    const links = await pagination
      .getByRole('link')
      .evaluateAll((elements) =>
        elements.map((element) => element.getAttribute('href') ?? '/sources'),
      );
    const card = page
      .locator('[data-company-source-card]')
      .filter({ has: page.getByRole('heading', { name: '滴滴', exact: true }) });
    for (const href of links) {
      if (await card.count()) break;
      await page.goto(href);
      await expect(pagination).toBeVisible();
    }
    await expect(card).toBeVisible();
    const selector = card.getByRole('combobox', { name: '滴滴招聘渠道', exact: true });
    await selector.click();
    await page.getByRole('option', { name: '校招', exact: true }).click();
    const panels = card.locator('[data-company-source-panel]');
    const previous = card.getByRole('button', { name: '上一个物理来源' });
    const next = card.getByRole('button', { name: '下一个物理来源' });
    await expect(panels).toHaveCount(1);
    await expect(previous).toHaveCount(0);
    await expect(next).toBeVisible();
    await expect(card.getByText('招聘渠道', { exact: true })).toHaveCount(0);
    await expect(card.getByText('下次执行', { exact: true })).toHaveCount(0);
    await expect(card.locator('details')).toHaveCount(0);
    await panels.getByRole('button', { name: '查看详情' }).click();
    const dialog = page.getByRole('dialog', { name: '官网来源详情' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('下次执行', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('heading', { name: '高级设置' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: /健康检查/ })).toBeVisible();
    await expect(dialog.locator('footer button').first()).toHaveText('健康检查');
    await expect(dialog.getByRole('button', { name: /^(停用|启用)$/, exact: true })).toBeVisible();
    await expect(dialog.locator('details')).toHaveCount(0);
    await dialog.getByRole('button', { name: '关闭详情' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(panels.getByRole('button', { name: '查看详情' })).toBeFocused();
    const firstUrl = await panels.locator('header a').getAttribute('href');
    await next.click();
    await expect(panels).toHaveCount(1);
    await expect(panels.locator('header a')).not.toHaveAttribute('href', firstUrl ?? '');
    await expect(next).toHaveCount(0);
    await expect(previous).toBeVisible();
    expect(await card.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await previous.click();
    await expect(panels.locator('header a')).toHaveAttribute('href', firstUrl ?? '');
    await next.click();
    await selector.click();
    await page.getByRole('option', { name: '全部', exact: true }).click();
    await expect(previous).toHaveCount(0);
    await expect(next).toHaveCount(0);
    await selector.click();
    await page.getByRole('option', { name: '校招', exact: true }).click();
    await expect(panels.locator('header a')).toHaveAttribute('href', firstUrl ?? '');
    await expect(previous).toHaveCount(0);
    await selector.click();
    await page.getByRole('option', { name: '实习', exact: true }).click();
    await expect(panels).toHaveCount(1);
    await expect(previous).toHaveCount(0);
    await expect(next).toHaveCount(0);
  }
});
test('只在对应渠道展示补充入口，并在打开的卡片中按时撤下', async ({ page }) => {
  await page.clock.install({ time: new Date('2098-12-31T23:00:00+08:00') });
  const resize = Promise.withResolvers<undefined>();
  const isResize = (url: string): boolean => {
    const address = new URL(url);
    return (
      address.pathname === '/api/sources/list' && address.searchParams.get('pageRows') === '30'
    );
  };
  await page.route('**/api/sources/list?*', async (route) => {
    if (isResize(route.request().url())) await resize.promise;
    await route.continue();
  });
  const resizing = page.waitForRequest((request) => isResize(request.url()));
  const resized = page.waitForResponse((response) => isResize(response.url()) && response.ok());
  await page.goto('/sources?pageSize=100');
  const card = page.locator('[data-company-source-card]').filter({
    has: page.getByRole('heading', { name: '腾讯校招', exact: true }),
  });
  const link = card.getByRole('link', { name: '样本校招公告' });
  try {
    // 首次点击发生在旧条数向网格行数换算的请求期间，卡片仍须可交互。
    await resizing;
    await expect(card).toBeVisible();
    await expect(link).toHaveCount(0);
    await card.getByRole('combobox', { name: '腾讯校招招聘渠道' }).click();
    await page.getByRole('option', { name: '校招', exact: true }).click();
    await expect(link).toHaveAttribute('href', 'https://example.org/campus');
  } finally {
    resize.resolve(undefined);
  }
  await resized;
  await expect(link).toHaveAttribute('href', 'https://example.org/campus');
  await page.clock.fastForward('01:00:00');
  await expect(link).toHaveCount(0);
});
