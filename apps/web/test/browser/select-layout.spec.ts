import { expect, test } from '@playwright/test';

test('职位类别合并通用和行业方向，共享方向只出现一次', async ({ page }) => {
  await page.goto('/jobs?status=active');
  const trigger = page.getByRole('combobox', { name: '职位类别', exact: true });
  await expect(trigger).toBeVisible();
  await trigger.click();
  for (const name of ['算法', '芯片验证', '冲压工艺', '可靠性测试']) {
    await expect(page.getByRole('option', { name, exact: true })).toHaveCount(1);
  }
  // 新能源插件默认关闭，官网职位只提供已启用行业，招聘平台仍支持完整分类。
  await expect(page.getByRole('option', { name: '电芯工艺', exact: true })).toHaveCount(0);
  await page.goto('/jobs?source=platform&status=active');
  await trigger.click();
  await expect(page.getByRole('option', { name: '电芯工艺', exact: true })).toHaveCount(1);
  await page.getByRole('option', { name: '电芯工艺', exact: true }).click();
  await expect(page.locator('[data-job-filters] input[name="subfamily"]')).toHaveValue('电芯工艺');
});

for (const key of ['ArrowDown', 'Enter', 'Space']) {
  test(`首次用 ${key} 打开公共下拉框可直接选择并恢复焦点`, async ({ page }) => {
    await page.goto('/jobs?status=active');
    const trigger = page.getByRole('combobox', { name: '状态', exact: true });
    await expect(trigger.locator(':scope > span').first()).toHaveText('仅在招');
    await trigger.press(key);
    await expect(page.getByRole('option', { name: '仅在招' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(trigger).toHaveAttribute('title', '仅待确认');
    await expect(trigger).toBeFocused();
    await expect(page.locator('[data-job-filters] input[name="status"]')).toHaveValue('stale');
  });
}

test('公共下拉框首次点击即可打开，关闭重开保留选中项和表单值', async ({ page }) => {
  await page.goto('/jobs?status=active');
  const trigger = page.getByRole('combobox', { name: '状态', exact: true });
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).not.toBeFocused();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await trigger.click();
  await page.getByRole('option', { name: '仅待确认', exact: true }).click();
  await expect(trigger).toHaveAttribute('title', '仅待确认');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(page.getByRole('option', { name: '仅待确认', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page.locator('[data-job-filters] input[name="status"]')).toHaveValue('stale');
});

test('模态窗口内的公共下拉框首次展开不丢失弹层与焦点', async ({ page }) => {
  await page.goto('/tasks?tab=usage');
  await page.getByRole('button', { name: '用量设置', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '用量设置' });
  const trigger = dialog.getByRole('combobox', { name: '趋势图样式', exact: true });
  await trigger.click();
  await expect(dialog.getByRole('listbox')).toBeVisible();
  await expect(dialog.getByRole('option', { name: '柱形图', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(trigger).toBeFocused();
  await expect(page.getByRole('listbox')).toHaveCount(0);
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
        // 求职意向的两列合计与触发框等宽，其他选单按首级面板对齐。
        const panels = page.getByRole('listbox');
        await expect(panels.first()).toBeVisible();
        const box = await panels.first().boundingBox();
        const triggerBox = await trigger.boundingBox();
        const category =
          route === '/profile' && (await trigger.getAttribute('aria-label')) === '职位类别';
        const end = category ? await panels.last().boundingBox() : box;
        if (!box || !triggerBox || !end) throw new Error('下拉框与选项应同时可见');
        expect(Math.abs(box.x - triggerBox.x)).toBeLessThanOrEqual(1);
        const menuWidth = end.x + end.width - box.x;
        expect(Math.abs(menuWidth - triggerBox.width)).toBeLessThanOrEqual(1);
        for (const panel of await panels.all()) {
          const rect = await panel.boundingBox();
          expect(rect?.x ?? -1).toBeGreaterThanOrEqual(0);
          expect((rect?.x ?? width) + (rect?.width ?? width)).toBeLessThanOrEqual(width);
        }
        for (const option of await panels.getByRole('option').all()) {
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
        await expect(panels).toHaveCount(0);
      }
    }
  });
}
