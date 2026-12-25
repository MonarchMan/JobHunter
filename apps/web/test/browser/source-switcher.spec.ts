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
    // 卡片操作区在宽窄屏下均与紧凑下拉框等高，展开后完整显示渠道名称。
    const buttons = card.locator('[data-company-source-controls] button');
    await expect(buttons).toHaveCount(3);
    const sizes = await buttons.evaluateAll((items) =>
      items.map((item) => item.getBoundingClientRect().height),
    );
    expect(sizes).toEqual([32, 32, 32]);
    await selector.click();
    await expect(page.getByRole('listbox')).toBeVisible();
    expect(
      await page.getByRole('option').evaluateAll((items) =>
        items.every((item) => {
          const text = item.firstElementChild;
          return text && text.scrollWidth <= text.clientWidth;
        }),
      ),
    ).toBe(true);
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
    await panels.getByRole('button', { name: '详情', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '官网来源详情' });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('dl[aria-label="职位统计"] dd')).toHaveText(['0', '0', '0', '0']);
    await expect(dialog.getByRole('link', { name: '任务', exact: true })).toHaveCount(0);
    await expect(dialog.getByText('下次执行', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('heading', { name: '高级设置' })).toHaveCount(0);
    await expect(dialog.getByRole('button')).toHaveCount(1);
    await expect(dialog.getByRole('button', { name: '关闭详情' })).toBeVisible();
    await expect(dialog.locator('details')).toHaveCount(0);
    await dialog.getByRole('button', { name: '关闭详情' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(panels.getByRole('button', { name: '详情', exact: true })).toBeFocused();
    const firstUrl = await panels.locator('header a').getAttribute('href');
    await next.click();
    await expect(panels).toHaveCount(1);
    await expect(panels.locator('header a')).not.toHaveAttribute('href', firstUrl ?? '');
    await expect(next).toHaveCount(0);
    await expect(previous).toBeVisible();
    await expect(dialog).toHaveCount(0);
    const secondUrl = await panels.locator('header a').getAttribute('href');
    await card.click({ position: { x: 8, y: 8 } });
    await expect(dialog.getByRole('heading').getByRole('link')).toHaveAttribute(
      'href',
      secondUrl ?? '',
    );
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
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

test('具体来源的操作居中，打开详情才查询职位存量并在总数旁展示最近新增', async ({
  page,
}, testInfo) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/job-counts')) requests.push(request.url());
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/sources?q=腾讯校招&pageSize=9&pageRows=3');
  const card = page.locator('[data-company-source-card]');
  await card.getByRole('combobox', { name: '腾讯校招招聘渠道' }).click();
  await page.getByRole('option', { name: '校招', exact: true }).click();
  const actions = card.locator('[data-source-links] > *');
  await expect(actions).toHaveText(['详情', '职位', '任务']);
  expect(requests).toHaveLength(0);
  const dialog = page.getByRole('dialog', { name: '官网来源详情' });
  await card.getByText('同步计划', { exact: true }).evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    window.getSelection()?.addRange(range);
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    window.getSelection()?.removeAllRanges();
  });
  await expect(dialog).toHaveCount(0);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const bounds = await card.boundingBox();
    const boxes = await actions.evaluateAll((items) =>
      items.map((item) => item.getBoundingClientRect()),
    );
    const [first, middle, last] = boxes;
    if (!bounds || !first || !middle || !last) throw new Error('来源操作未显示');
    expect(first.y).toBe(middle.y);
    expect(middle.y).toBe(last.y);
    expect(Math.abs(first.left + last.right - (2 * bounds.x + bounds.width))).toBeLessThan(2);
    await card.screenshot({ path: testInfo.outputPath(`source-card-${String(width)}.png`) });
    await card.click({ position: { x: 8, y: 8 } });
    const stats = dialog.locator('dl[aria-label="职位统计"]');
    await expect(stats.locator('dt')).toHaveText(['职位总数', '在招', '待确认', '已关闭']);
    await expect(stats.locator('dd')).toHaveText(['3(+3)', '1', '1', '1']);
    const columns = await stats.evaluate(
      (element) => getComputedStyle(element).gridTemplateColumns,
    );
    expect(columns.split(' ')).toHaveLength(width === 1280 ? 4 : 2);
    await expect(dialog.getByText(/最近运行|尚无同步运行/)).toHaveCount(0);
    await expect(dialog.getByRole('link', { name: '职位', exact: true })).toHaveAttribute(
      'href',
      /sourceSlug=browser-fixture-tencent-campus/,
    );
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
    await dialog.screenshot({ path: testInfo.outputPath(`source-details-${String(width)}.png`) });
    await stats.getByText('(+3)', { exact: true }).hover();
    await expect(dialog.getByRole('tooltip')).toHaveText('最近一次同步新增 3 个职位');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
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
