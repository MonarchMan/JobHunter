import { expect, test } from '@playwright/test';

test('任务表头切换排序并保留筛选，重置任务页码', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/tasks?range=all&type=source.job-detail&taskPage=2&taskPageSize=10&agentPage=2');
  await page.getByRole('button', { name: '暂停自动刷新' }).click();
  const table = page.getByRole('table', { name: '后台任务列表' });
  const duration = table.getByRole('columnheader', { name: '耗时' });
  const attempts = table.getByRole('columnheader', { name: '尝试次数' });
  await expect(table.locator('[aria-sort]')).toHaveCount(0);
  await duration.getByRole('link', { name: '按耗时降序排列' }).click();
  await expect(duration).toHaveAttribute('aria-sort', 'descending');
  const query = new URL(page.url()).searchParams;
  expect(query.get('range')).toBe('all');
  expect(query.get('type')).toBe('source.job-detail');
  expect(query.get('taskPage')).toBeNull();
  expect(query.get('taskPageSize')).toBe('10');
  expect(query.get('agentPage')).toBe('2');
  expect(query.get('taskSort')).toBe('duration');
  expect(query.get('taskDirection')).toBe('desc');

  await duration.getByRole('link', { name: '按耗时升序排列' }).click();
  await expect(duration).toHaveAttribute('aria-sort', 'ascending');
  await attempts.getByRole('link', { name: '按尝试次数降序排列' }).click();
  await expect(attempts).toHaveAttribute('aria-sort', 'descending');
  await expect(table.locator('[aria-sort]')).toHaveCount(1);

  await page.getByRole('button', { name: '搜索', exact: true }).click();
  await expect(page).toHaveURL(/taskSort=attempts&taskDirection=desc/);
  await expect(attempts).toHaveAttribute('aria-sort', 'descending');
});

for (const width of [1440, 1000, 390]) {
  test(`task sections stack heading, records and centered pagination at ${String(width)}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tasks?range=all');
    await expect(page.locator('[data-task-section]')).toBeVisible();
    // 1、模拟全局基础样式最后加载，稳定覆盖与 CSS 分块顺序有关的布局回归。
    await page.addStyleTag({
      content:
        '.panel { display: flex; align-items: end; justify-content: space-between; gap: 2rem; }',
    });
    for (const kind of ['task', 'agent']) {
      const section = page.locator(`[data-${kind}-section]`);
      const heading = section.locator('h2');
      const records = section.locator(`[data-${kind}-table]`);
      const pagination = section.getByRole('navigation');
      await expect(section).toHaveCSS('display', 'block');
      const boxes = await Promise.all([
        heading.boundingBox(),
        records.boundingBox(),
        pagination.boundingBox(),
        pagination.locator('a[aria-current="page"]').locator('..').boundingBox(),
      ]);
      const [h, table, nav, pages] = boxes;
      if (!h || !table || !nav || !pages) throw new Error('列表布局区域不可见');
      // 2、几何断言覆盖上下顺序、完整底栏宽度及页码居中，而不依赖截图人工判断。
      expect(h.y + h.height).toBeLessThanOrEqual(table.y + 1);
      expect(table.y + table.height).toBeLessThanOrEqual(nav.y + 1);
      expect(Math.abs(nav.x - table.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(nav.width - table.width)).toBeLessThanOrEqual(1);
      expect(Math.abs(pages.x + pages.width / 2 - (nav.x + nav.width / 2))).toBeLessThanOrEqual(1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await page.screenshot({
      path: testInfo.outputPath(`tasks-${String(width)}.png`),
      fullPage: true,
    });
  });
}
