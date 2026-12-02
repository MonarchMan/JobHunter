import { expect, test } from '@playwright/test';

test('groups mobile job card content without clipping long locations or crowding actions', async ({
  page,
}) => {
  await page.goto('/jobs?sort=published_desc');
  const card = page.getByRole('row').filter({
    has: page.getByRole('link', { name: 'AI 产品实习生', exact: true }),
  });
  await expect(card).toBeVisible();

  for (const width of [568, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    // 1、标题与分数、公司与地点、操作与日期分别共用一行。
    const [selection, title, company, location, score, date, actions] = await card
      .getByRole('cell')
      .evaluateAll((cells) =>
        cells.map((cell) => {
          const { top, bottom, left, right } = cell.getBoundingClientRect();
          return { top, bottom, left, right };
        }),
      );
    if (!selection || !title || !company || !location || !score || !date || !actions)
      throw new Error('职位卡片缺少单元格');
    expect(Math.abs(selection.top - title.top)).toBeLessThanOrEqual(2);
    expect(Math.abs(score.top - title.top)).toBeLessThanOrEqual(2);
    expect(title.right).toBeLessThan(score.left);
    expect(company.top).toBeLessThan(location.bottom);
    expect(location.top).toBeLessThan(company.bottom);
    expect(company.right).toBeLessThan(location.left);
    expect(date.top).toBeLessThan(actions.bottom);
    expect(actions.top).toBeLessThan(date.bottom);
    expect(actions.right).toBeLessThan(date.left);

    // 2、长地点直接换行可读；操作仍在卡片内，不撑宽页面。
    const locationText = card.locator('.location-truncate > span').first();
    await expect(locationText).toHaveCSS('white-space', 'normal');
    expect(await locationText.evaluate((text) => text.scrollWidth)).toBeLessThanOrEqual(
      await locationText.evaluate((text) => text.clientWidth),
    );
    await expect(card.getByRole('link', { name: '官网投递' })).toBeVisible();
    await expect(card.getByRole('button', { name: '评分', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  }
});
