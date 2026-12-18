import { expect, test } from '@playwright/test';

test('官网公司实时搜索覆盖全部分页，宽窄屏工具栏位于页签下方', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/sources?page=2&pageSize=9&pageRows=3');
  const search = page.getByRole('searchbox', { name: '搜索公司' });
  const cards = page.locator('[data-company-source-card]');
  const tabs = page.getByRole('navigation', { name: '招聘来源分类' });
  const sync = page.getByRole('button', { name: '全部同步 全部官网来源' });
  const pagination = page.getByRole('navigation', { name: '招聘来源分页' });
  await search.fill('腾讯');
  await expect(cards.getByRole('heading', { name: '腾讯', exact: true })).toBeVisible();
  await expect(cards).toHaveCount(2);
  await expect(pagination.getByText('共 2 条')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('page')).toBe('1');

  // 慢导航期间继续输入，前一次响应不能覆盖最新关键词。
  await page.route('**/api/sources/list?*', async (route) => {
    if (new URL(route.request().url()).searchParams.get('q') === '小米') {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    await route.continue();
  });
  const request = page.waitForRequest(
    (candidate) => new URL(candidate.url()).searchParams.get('q') === '小米',
  );
  await search.fill('小米');
  await request;
  await search.fill('HUAWEI');
  await expect(cards.getByRole('heading', { name: '华为', exact: true })).toBeVisible();
  await expect(cards).toHaveCount(1);
  await expect(search).toHaveValue('HUAWEI');

  await page.setViewportSize({ width: 390, height: 900 });
  await expect(pagination.getByRole('combobox')).toHaveText('3 条/页');
  await expect(search).toHaveValue('HUAWEI');
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const [header, input, button] = await Promise.all([
      tabs.boundingBox(),
      search.boundingBox(),
      sync.boundingBox(),
    ]);
    if (!header || !input || !button) throw new Error('来源工具栏未显示');
    expect(input.y).toBeGreaterThan(header.y + header.height);
    expect(Math.abs(input.y - button.y)).toBeLessThan(1);
    expect(input.x + input.width).toBeLessThan(button.x);
    expect(button.x + button.width).toBeLessThanOrEqual(width);
  }
  await search.fill('没有这家公司的搜索样本');
  await expect(page.getByRole('heading', { name: '没有匹配的公司' })).toBeVisible();
  await expect(sync).toBeVisible();
  await page.reload();
  await expect(search).toHaveValue('没有这家公司的搜索样本');
  await search.fill('');
  await expect(cards).toHaveCount(9);
  await expect(page.getByRole('heading', { name: '没有匹配的公司' })).toHaveCount(0);

  // 搜索有多页结果时，翻页与条数切换都继续携带关键词。
  await page.setViewportSize({ width: 390, height: 900 });
  await search.fill('i');
  const second = pagination.getByRole('link', { name: '2', exact: true });
  await expect(second).toHaveAttribute('href', /q=i$/);
  await expect(pagination.getByRole('combobox')).toHaveText('3 条/页');
  await second.click();
  await expect(second).toHaveAttribute('aria-current', 'page');
  await expect(search).toHaveValue('i');
  const selector = pagination.getByRole('combobox');
  await selector.click();
  await page.getByRole('option', { name: '6 条/页', exact: true }).click();
  await expect(selector).toHaveText('6 条/页');
  await expect(pagination.getByRole('link', { name: '1', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(new URL(page.url()).searchParams.get('q')).toBe('i');
});

/** 按实际卡片边界验证列数，同时检查最窄列仍容得下标题、健康标签和同步操作。 */
test('官网来源公司卡随内容区宽度排列，常用桌面每行三家', async ({ page }) => {
  await page.goto('/sources');
  const cards = page.locator('[data-source-list] > [data-company-source-card]');
  await expect(cards.first()).toBeVisible();
  for (const [width, columns] of [
    [390, 1],
    [820, 2],
    [1280, 3],
    [1440, 3],
    [1800, 4],
    [2160, 5],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    const selector = page.getByRole('combobox', { name: '招聘来源分页每页数量' });
    const options = [3, 6, 15, 30].map((rows) => `${String(rows * columns)} 条/页`);
    await expect(selector).toHaveText(options[0] ?? '');
    await selector.click();
    await expect(page.getByRole('option')).toHaveText(options);
    await page.keyboard.press('Escape');
    // 1、以第一排真实卡片的顶边计数，隐藏或移出视口的卡片不能造成假阳性。
    const layout = await cards.evaluateAll((elements) => {
      const boxes = elements.map((card) => card.getBoundingClientRect());
      const first = boxes[0];
      const row = boxes.filter((box) => first && Math.abs(box.top - first.top) < 1);
      // 2、公司名称和渠道选择应完整落在各自操作之前，长公司名可在标题内换行。
      const overlaps = (card: Element, left: string, right: string): boolean => {
        const a = card.querySelector(left)?.getBoundingClientRect();
        const b = card.querySelector(right)?.getBoundingClientRect();
        return !a || !b || a.right > b.left + 1;
      };
      return {
        columns: row.length,
        insideViewport: row.every((box) => box.left >= 0 && box.right <= window.innerWidth),
        overlap: elements.some(
          (card) =>
            overlaps(card, 'h2', '[data-company-channel-health]') ||
            overlaps(
              card,
              '[data-company-channel-selector]',
              '[data-company-source-header-actions]',
            ),
        ),
      };
    });
    expect(layout, `${String(width)}px 的官网来源卡片`).toEqual({
      columns,
      insideViewport: true,
      overlap: false,
    });
  }

  await page.setViewportSize({ width: 820, height: 900 });
  const pagination = page.getByRole('navigation', { name: '招聘来源分页' });
  await expect(pagination.getByRole('combobox')).toHaveText('6 条/页');
  const total = Number(/\d+/.exec(await pagination.getByText(/^共 \d+ 条$/).innerText())?.[0]);
  const last = pagination.getByRole('link').last();
  await last.click();
  await expect(last).toHaveAttribute('aria-current', 'page');
  await expect(cards).toHaveCount(total % 6 || 6);
  await expect(pagination.getByRole('combobox')).toHaveText('6 条/页');
});
