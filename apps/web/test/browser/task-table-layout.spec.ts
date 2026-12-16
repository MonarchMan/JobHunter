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

test('任务和 Agent 表格的单元格可以拖选文字并保留行点击入口', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/tasks?range=all&type=maintenance.sqlite');
  await page.getByRole('button', { name: '暂停自动刷新' }).click();

  for (const [tableName, recordName, value, dialogName] of [
    ['后台任务列表', '数据库空间整理', '1 min 30 s', '任务详情'],
    ['Agent 运行列表', '职位分析', '120 / 80', 'Agent 运行详情'],
  ] as const) {
    const table = page.getByRole('table', { name: tableName });
    const row = table.locator('tbody tr').filter({
      has: page.getByRole('button', { name: recordName, exact: true }),
    });
    const title = row.getByRole('button', { name: recordName, exact: true });
    const titleCell = row.getByRole('cell').first();
    await expect(titleCell).toHaveCSS('cursor', 'pointer');
    for (const [text, expected] of [
      [title, recordName],
      [row.getByText(value, { exact: true }).first(), value],
    ] as const) {
      await text.scrollIntoViewIfNeeded();
      const bounds = await text.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const { left, right, top, height } = range.getBoundingClientRect();
        return { left, right, y: top + height / 2 };
      });
      await page.evaluate(() => window.getSelection()?.removeAllRanges());
      const startX = bounds.right + 4;
      // 字面和周围的起选留白都要显示系统的文本光标。
      for (const x of [(bounds.left + bounds.right) / 2, startX]) {
        await page.mouse.move(x, bounds.y);
        await expect
          .poll(() =>
            page.evaluate(
              ({ x, y }) => {
                const hit = document.elementFromPoint(x, y);
                return hit && getComputedStyle(hit).cursor;
              },
              { x, y: bounds.y },
            ),
          )
          .toBe('text');
      }
      await page.mouse.down();
      await page.mouse.move(bounds.left - 1, bounds.y, { steps: 8 });
      await page.mouse.up();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect
        .poll(() => page.evaluate(() => window.getSelection()?.toString().trim()))
        .toBe(expected);
    }
    // 记录真实复制快捷键的选区，避免测试修改系统剪贴板。
    await page.evaluate(() => {
      document.addEventListener(
        'copy',
        (event) => {
          document.body.dataset.copiedText = window.getSelection()?.toString().trim() ?? '';
          event.preventDefault();
        },
        { once: true },
      );
    });
    await page.keyboard.press('ControlOrMeta+c');
    await expect(page.locator('body')).toHaveAttribute('data-copied-text', value);

    const statusCell = row.getByRole('cell').nth(1);
    await statusCell.locator('.status').dblclick();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => window.getSelection()?.toString().trim()))
      .toMatch(/\p{Script=Han}/u);

    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await titleCell.hover({ position: { x: 4, y: 4 } });
    await expect(titleCell).toHaveCSS('cursor', 'pointer');
    await statusCell.click({ position: { x: 4, y: 4 } });
    const dialog = page.getByRole('dialog', { name: dialogName });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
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
