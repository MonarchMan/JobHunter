import { expect, test } from '@playwright/test';

test('日程下方并列任务和今日用量，窄屏按顺序堆叠', async ({ page }, testInfo) => {
  await page.goto('/');
  const calendar = page.getByRole('region', { name: '日程', exact: true });
  const tasks = page.getByRole('region', { name: '需要处理' });
  const usage = page.getByRole('region', { name: '今日用量' });
  const overview = page.getByRole('region', { name: '工作台概览' });
  await expect(usage.getByText('$0.09', { exact: true })).toBeVisible();
  await expect(tasks).toHaveCount(1);
  for (const width of [1280, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const [schedule, left, right, metrics] = await Promise.all(
      [calendar, tasks, usage, overview].map((item) => item.boundingBox()),
    );
    if (!schedule || !left || !right || !metrics) throw new Error('工作台缺少日程或统计卡片');
    expect(left.y).toBeGreaterThan(schedule.y + schedule.height);
    expect(right.y + right.height).toBeLessThan(metrics.y);
    expect(left.x).toBeCloseTo(schedule.x);
    expect(right.x + right.width).toBeCloseTo(schedule.x + schedule.width);
    if (width >= 768) {
      expect(right.x).toBeGreaterThan(left.x + left.width);
      expect(right.y).toBeCloseTo(left.y);
      expect(right.width).toBeCloseTo(left.width, 0);
      expect(right.height).toBeCloseTo(left.height);
    } else {
      expect(right.x).toBeCloseTo(left.x);
      expect(right.y).toBeGreaterThan(left.y + left.height);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    await tasks
      .locator('..')
      .screenshot({ path: testInfo.outputPath(`daily-${String(width)}.png`) });
  }
});

test('工作台沿用统计币种，关闭页签摘要仍可直达当天用量', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    document.cookie = 'usage-currency=CNY; Path=/';
    document.cookie = 'usage-today=; Path=/';
  });
  await page.reload();
  const usage = page.getByRole('region', { name: '今日用量' });
  await expect(usage.getByText('¥0.62', { exact: true })).toBeVisible();
  await usage.getByRole('link', { name: '查看用量' }).click();
  await expect(page).toHaveURL(/\/tasks\?tab=usage&range=today$/);
  await expect(page.getByRole('button', { name: '成本', exact: true })).toContainText('¥0.62');
});

for (const width of [1280, 390]) {
  test(`daily dashboard supports persistent setup folding at ${String(width)}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const steps = page.locator('section[aria-labelledby="setup-title"]');
    // 1、已完成初始化的夹具默认收起；用户展开选择在刷新后保留。
    await expect(steps.getByText('初始设置已完成')).toBeVisible();
    const toggle = steps.getByRole('button', { name: '展开引导' });
    await expect(toggle).toHaveText('');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveCSS('border-top-style', 'solid');
    await expect(toggle).toHaveCSS('border-top-width', '1px');
    await expect(toggle.locator('svg path')).toHaveAttribute('d', 'm6 9 6 6 6-6');
    const headingBox = await steps.getByRole('heading').boundingBox();
    const toggleBox = await toggle.boundingBox();
    if (!headingBox || !toggleBox) throw new Error('Missing setup controls');
    expect(toggleBox.x).toBeGreaterThan(headingBox.x + headingBox.width);
    expect(toggleBox.x - headingBox.x - headingBox.width).toBeLessThan(20);
    expect(
      Math.abs(toggleBox.y + toggleBox.height / 2 - headingBox.y - headingBox.height / 2),
    ).toBeLessThan(2);
    await toggle.click();
    await expect(steps.locator('ol')).toBeVisible();
    await expect(
      steps.getByRole('button', { name: '收起引导' }).locator('svg path'),
    ).toHaveAttribute('d', 'm6 15 6-6 6 6');
    await page.reload();
    await expect(steps.locator('ol')).toBeVisible();
    await steps.getByRole('button', { name: '收起引导' }).click();
    await expect(steps.locator('ol')).toBeHidden();
    // 2、活动板块已移除，窄屏仍不溢出。
    await expect(page.getByRole('heading', { name: '最近活动' })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    const hero = await page.locator('section[aria-labelledby="dashboard-title"]').boundingBox();
    expect(hero?.height).toBeLessThan(350);
    await page.screenshot({ path: testInfo.outputPath('dashboard.png'), fullPage: true });
  });
}
