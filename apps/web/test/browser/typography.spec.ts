import { expect, test } from '@playwright/test';

for (const width of [390, 1280]) {
  test(`公共排版与 SVG 空状态在 ${String(width)}px 下保留布局和操作`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/jobs?q=__typography_no_matching_jobs__');
    const empty = page.getByRole('region', { name: '没有符合条件的职位' });
    await expect(empty).toBeVisible();

    // 1、装饰图标仍可见，但没有会触发字符字体回退的文本节点。
    const icon = empty.locator('.empty-state-icon');
    await expect(icon).toHaveAttribute('aria-hidden', 'true');
    await expect(icon).toHaveText('');
    await expect(icon.locator('svg')).toBeVisible();

    // 2、标题与筛选摘要复用加粗字重，链接按钮复用正文字重。
    const summary = page.locator('summary').filter({ hasText: '筛选职位' });
    await expect(summary).toHaveCSS('font-weight', '700');
    await expect(empty.getByRole('heading')).toHaveCSS('font-weight', '700');
    const action = empty.getByRole('link', { name: '管理招聘来源' });
    await expect(action).toHaveCSS('font-weight', '400');
    // 带条件直达时默认展开；先用键盘收起，检查紧凑空状态，再展开检查控件。
    await summary.press('Enter');
    const box = await empty.boundingBox();
    if (!box) throw new Error('空状态没有可见布局区域');
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await page.screenshot({ path: testInfo.outputPath('empty-state.png'), fullPage: true });

    // 3、展开筛选后的正文输入不受标题字重影响，原生空状态操作仍可导航。
    await summary.press('Enter');
    await expect(page.getByRole('combobox', { name: '状态', exact: true })).toHaveCSS(
      'font-weight',
      '400',
    );
    await action.press('Enter');
    await expect(page.getByRole('navigation', { name: '招聘来源分类' })).toBeVisible();
  });
}
