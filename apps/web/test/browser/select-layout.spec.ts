import { expect, test } from '@playwright/test';

test('首次聚焦的下拉框保留选中名称并支持键盘选择', async ({ page }) => {
  await page.goto('/jobs?status=active');
  const trigger = page.getByRole('combobox', { name: '状态', exact: true });
  await expect(trigger.locator(':scope > span').first()).toHaveText('仅在招');
  await trigger.press('ArrowDown');
  await expect(page.getByRole('option', { name: '仅在招' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(trigger).toHaveAttribute('title', '仅待确认');
  await expect(trigger).toBeFocused();
});

test('公共下拉框按最长选项定宽，超出上限时保留完整名称', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/jobs?category=internship&status=active');
  const trigger = page.getByRole('combobox', { name: '状态', exact: true });
  await expect(trigger).toHaveAttribute('title', '仅在招');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const width = (await trigger.boundingBox())?.width ?? 0;

  await trigger.click();
  const longer = page.getByRole('option', { name: '在招和待确认', exact: true });
  const optionText = longer.locator('span').first();
  expect(await optionText.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
    true,
  );
  await longer.click();
  await expect(trigger).toHaveAttribute('title', '在招和待确认');
  expect((await trigger.boundingBox())?.width).toBe(width);

  // 放大测试字段字体，让同一选项超过固定上限，而不修改真实选项或共享夹具。
  const dimensions = await trigger.evaluate((element) => {
    element.style.fontSize = '64px';
    const text = element.querySelector('span:first-child');
    const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    return {
      width: element.getBoundingClientRect().width,
      limit: 18 * rootFontSize,
      clipped: text !== null && text.scrollWidth > text.clientWidth,
    };
  });
  expect(dimensions.width).toBeCloseTo(dimensions.limit, 0);
  expect(dimensions.clipped).toBe(true);
  await trigger.click();
  await expect(longer).toHaveAttribute('title', '在招和待确认');
  await expect(optionText).toHaveCSS('text-overflow', 'ellipsis');
});

for (const width of [390, 1280]) {
  test(`dropdown options remain single-line within a ${String(width)}px viewport`, async ({
    page,
  }) => {
    // 单个用例巡检六页的全部选项及几何属性，不与一次页面交互共用时间预算。
    test.slow();
    await page.setViewportSize({ width, height: 1000 });
    for (const route of [
      '/jobs?category=internship',
      '/tasks',
      '/settings',
      '/profile',
      '/sources',
      '/interview/research',
    ]) {
      await page.goto(route);
      const triggers = page.locator('[data-authored-select-trigger]');
      for (const trigger of await triggers.all()) {
        if (!(await trigger.isVisible()) || !(await trigger.isEnabled())) continue;
        await trigger.click();
        const popup = page.locator('[data-authored-select-content]');
        await expect(popup).toBeVisible();
        const box = await popup.boundingBox();
        const triggerBox = await trigger.boundingBox();
        expect(Math.abs((box?.x ?? 0) - (triggerBox?.x ?? 0))).toBeLessThanOrEqual(1);
        expect(Math.abs((box?.width ?? 0) - (triggerBox?.width ?? 0))).toBeLessThanOrEqual(1);
        expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
        expect((box?.x ?? width) + (box?.width ?? width)).toBeLessThanOrEqual(width);
        for (const option of await popup.getByRole('option').all()) {
          await expect(option).toHaveCSS('white-space', 'nowrap');
          await expect(option).toHaveCSS(
            'font-size',
            await trigger.evaluate((element) => getComputedStyle(element).fontSize),
          );
          await expect(option).toHaveCSS('text-align', 'left');
          const lines = await option
            .locator('span')
            .first()
            .evaluate((element) => {
              const range = document.createRange();
              range.selectNodeContents(element);
              return new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top)))
                .size;
            });
          expect(lines).toBeLessThanOrEqual(1);
        }
        await page.keyboard.press('Escape');
        await expect(popup).toHaveCount(0);
      }
    }
  });
}
