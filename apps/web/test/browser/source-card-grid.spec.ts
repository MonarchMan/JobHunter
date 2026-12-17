import { expect, test } from '@playwright/test';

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
