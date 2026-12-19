import { expect, test } from '@playwright/test';

test('职位表滚动和调整字号时列对齐，屏外操作可聚焦且不改变表高', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 360 });
  await page.goto('/jobs?source=platform&provider=boss&sort=updated_desc&direction=asc');
  const table = page.getByRole('table', { name: '可投递职位列表' });
  const rows = table.locator('tbody tr');
  // 等待真实表格接管选择状态，避免在 React 水合时插入额外行，导致整表重新渲染。
  const all = table.getByRole('checkbox', { name: '选择当前页全部职位' });
  await all.click();
  await expect(rows.last().getByRole('checkbox')).toBeChecked();
  await all.uncheck();
  // 仅扩充布局样本，保留首尾的真实控件，不改变其他分页用例共享的职位数据。
  await rows.first().evaluate((first) => {
    const count = first.parentElement?.childElementCount ?? 0;
    first.after(...Array.from({ length: 100 - count }, () => first.cloneNode(true)));
  });
  await expect(rows).toHaveCount(100);
  await expect(rows.last()).not.toBeInViewport();

  // 末行从未进入视口时，切换全选也不能让浏览器第一次查找漏掉它。
  await all.check();
  await all.uncheck();
  const found = await page.evaluate(() => {
    const browser = window as Window & { find?(text: string): boolean };
    return browser.find?.('BOSS 平台工程师 11');
  });
  expect(found).toBe(true);
  await expect(rows.last()).toBeInViewport();

  // 先访问末行，再缩小字号返回首行，覆盖浏览器保留离屏尺寸的情况。
  for (const [size, row] of [
    ['18px', rows.last()],
    ['14px', rows.first()],
  ] as const) {
    await page.evaluate((fontSize) => {
      document.documentElement.style.fontSize = fontSize;
    }, size);
    const height = await table.evaluate((element) => element.clientHeight);
    const score = row.getByRole('button', { name: '评分', exact: true });
    await score.focus();
    await expect(score).toBeFocused();
    await expect(score).toBeInViewport({ ratio: 1 });

    // 回到表格左端，再从投递链接用键盘切到评分，横向补滚不应带动页面上下跳动。
    await page.keyboard.press('Shift+Tab');
    const apply = row.getByRole('link', { name: '投递', exact: true });
    await expect(apply).toBeFocused();
    await expect(apply).toBeInViewport({ ratio: 1 });
    await table.locator('..').evaluate((container) => {
      container.scrollLeft = 0;
    });
    const scrollY = await page.evaluate(() => window.scrollY);
    await page.keyboard.press('Tab');
    await expect(score).toBeFocused();
    await expect(score).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
    await expect(table).toHaveJSProperty('clientHeight', height);
    const columns = await table
      .locator('th')
      .evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().left));
    expect(
      await row
        .locator('td')
        .evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().left)),
    ).toEqual(columns);
  }
});

for (const route of ['/jobs', '/tasks']) {
  test(`table uses page vertical scrolling on ${route}`, async ({ page }) => {
    // 1、使用桌面表格仍可见的窄视口，覆盖横向溢出和页面纵向滚动。
    await page.setViewportSize({ width: 1000, height: 500 });
    await page.goto(route);
    const table = page.locator('table').first();
    const container = table.locator('..');
    await expect(table).toBeVisible();
    // Agent 运行列表单独居中，不修改其他表格的公共对齐样式。
    if (route === '/tasks') {
      const agentTable = page.locator('[data-agent-table]');
      for (const cell of await agentTable.locator('th, td').all()) {
        await expect(cell).toHaveCSS('text-align', 'center');
        await expect(cell).toHaveCSS('vertical-align', 'middle');
      }
    }
    await expect(container).toHaveCSS('overflow-x', 'auto');
    await expect(container).toHaveCSS('overflow-y', 'hidden');
    await expect(container).toHaveCSS('scrollbar-gutter', 'auto');
    expect(
      await container.evaluate((element) => element.scrollHeight - element.clientHeight),
    ).toBeLessThanOrEqual(1);

    // 2、表格内的纵向滚轮由页面处理，不改变表格自身的纵向位置。
    await container.evaluate((element) => {
      window.scrollTo(0, window.scrollY + element.getBoundingClientRect().top - 80);
    });
    const before = await page.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(0);
    const bounds = await container.boundingBox();
    if (!bounds) throw new Error('表格容器不可见');
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + 40);
    await page.mouse.wheel(0, -200);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(before);
    expect(await container.evaluate((element) => element.scrollTop)).toBe(0);

    // 3、列宽超出时仍能横向浏览，页面本身不产生横向溢出。
    const overflow = await container.evaluate((element) => {
      element.scrollLeft = 200;
      return { width: element.scrollWidth - element.clientWidth, left: element.scrollLeft };
    });
    if (overflow.width > 0) expect(overflow.left).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      1000,
    );
  });
}
