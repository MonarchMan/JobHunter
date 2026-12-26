import { expect, test, type Locator } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { jobDirections } from '@jobhunter/recruitment/domain/taxonomy';

/** 按行业声明逐项核对名称、顺序及可选范围，避免测试单独维护一份过期清单。 */
function subfamilyOptions(family: string): string[] {
  return [
    '不限',
    ...jobDirections.filter((item) => item.family === family).map((item) => item.name),
  ];
}

/** 两级列表共用触发框宽度，平分扣除列间距后的空间；短列表也和另一列等高。 */
async function expectAlignedColumns(
  field: Locator,
  families: Locator,
  directions: Locator,
): Promise<void> {
  const [trigger, left, right] = await Promise.all([
    field.boundingBox(),
    families.boundingBox(),
    directions.boundingBox(),
  ]);
  if (!trigger || !left || !right) throw new Error('职位类别和两级列表应同时可见');
  expect(Math.abs(left.x - trigger.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(right.x + right.width - trigger.x - trigger.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(left.width - right.width)).toBeLessThanOrEqual(1);
  const gap = right.x - left.x - left.width;
  expect(gap).toBeGreaterThanOrEqual(-1);
  expect(gap).toBeLessThanOrEqual(6);
  expect(Math.abs(left.y - right.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(left.y + left.height - right.y - right.height)).toBeLessThanOrEqual(1);
  await expect(families).toBeInViewport({ ratio: 1 });
  await expect(directions).toBeInViewport({ ratio: 1 });
}

test('保存失败保留类别、细分与意向草稿', async ({ page }) => {
  await page.goto('/profile');
  const field = page.getByRole('combobox', { name: '职位类别', exact: true });
  await field.click();
  await page.getByRole('option', { name: '设计', exact: true }).click();
  await page.getByRole('option', { name: '交互设计', exact: true }).click();
  const intended = page.getByRole('textbox', { name: '意向岗位', exact: true });
  await intended.fill('交互设计师');
  await page.route('**/api/profile', async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    await route.fulfill({ status: 503, json: { error: { message: '暂时无法保存，请重试。' } } });
  });
  await page.getByRole('button', { name: '保存简历', exact: true }).click();
  await expect(page.getByText('暂时无法保存，请重试。', { exact: true })).toBeVisible();
  await expect(field).toHaveText('设计 / 交互设计');
  await expect(intended).toHaveValue('交互设计师');
  await expect(page.getByRole('button', { name: '保存简历', exact: true })).toBeEnabled();
});

test('类别逐级选择时并排展示大类和细分，仅叶子确认，悬停与取消保持原值', async ({ page }) => {
  await page.goto('/profile');
  const field = page.getByRole('combobox', { name: '职位类别', exact: true });
  const families = page.getByRole('listbox', { name: '职位类别', exact: true });
  const directions = page.getByRole('listbox', { name: '职位类别：研发' });
  await expect(page.getByRole('combobox', { name: '细分岗位（可选）' })).toHaveCount(0);
  await field.click();
  const research = families.getByRole('option', { name: '研发', exact: true });
  await research.click();
  await expect(directions.getByRole('option')).toHaveText(subfamilyOptions('研发'));
  await expect(page.getByRole('option', { name: '返回职位类别' })).toHaveCount(0);
  await expectAlignedColumns(field, families, directions);
  await expect(page.getByText('不限 / 待确认', { exact: true })).toHaveCount(0);
  await page.getByRole('option', { name: '后端', exact: true }).click();
  await expect(field).toHaveText('研发 / 后端');
  await expect(field).toBeFocused();

  // 1、重新打开定位已选细分，悬停其他大类不提交中间状态，Escape 及外部点击均保留原选择。
  await field.click();
  await expect(directions.getByRole('option', { name: '后端', exact: true })).toBeFocused();
  await families.getByRole('option', { name: '产品', exact: true }).hover();
  const product = page.getByRole('listbox', { name: '职位类别：产品' });
  await expect(product.getByRole('option')).toHaveText(subfamilyOptions('产品'));
  await expect(page.locator('input[name="jobCategory"]')).toHaveValue('研发/后端');
  await page.keyboard.press('Escape');
  await expect(field).toHaveText('研发 / 后端');
  await expect(field).toBeFocused();
  await field.click();
  await page.getByRole('option', { name: '设计', exact: true }).click();
  await expect(page.getByRole('listbox', { name: '职位类别：设计' })).toBeVisible();
  await page.mouse.click(10, 10);
  await expect(field).toHaveText('研发 / 后端');
  await expect(field).toBeFocused();

  // 2、直接切换大类，无细分的大类仍须显式确认“不限”。
  await field.click();
  await families.getByRole('option', { name: '市场', exact: true }).click();
  const market = page.getByRole('listbox', { name: '职位类别：市场' });
  await expect(market.getByRole('option')).toHaveText(['不限']);
  await expectAlignedColumns(field, families, market);
  await page.getByRole('option', { name: '不限', exact: true }).click();
  await expect(field).toHaveText('市场 / 不限');
  await field.click();
  await page.getByRole('option', { name: '请选择职位大类', exact: true }).click();
  await expect(field).toHaveText('请选择职位大类');
  await expect(page.locator('input[name="jobCategory"]')).toHaveValue('');
  await field.click();
  await expect(families.getByRole('option').first()).toBeFocused();
  await expect(page.getByRole('listbox')).toHaveCount(1);

  // 3、首次悬停展开细分后父项文字仍靠原左边界，避免随列表收窄而横移。
  const familyText = research.getByText('研发', { exact: true });
  const before = await familyText.boundingBox();
  await research.hover();
  await expect(directions).toBeVisible();
  await expectAlignedColumns(field, families, directions);
  const after = await familyText.boundingBox();
  if (!before || !after) throw new Error('展开细分前后应保留原大类选项');
  expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(1);
  await expect(page.locator('input[name="jobCategory"]')).toHaveValue('');

  // 4、七字细分选中后要为勾选图标留出空间。整数 scrollWidth 会漏掉不足 1px 的截断。
  const longOption = directions.getByRole('option', { name: '半导体设备研发', exact: true });
  await longOption.click();
  await field.click();
  await expect(longOption).toBeFocused();
  const space = await longOption.evaluate((option) => {
    const label = option.firstElementChild;
    const indicator = option.querySelector('[aria-hidden="true"]');
    if (!label || !indicator) throw new Error('选中项应包含文字与勾选图标');
    const range = document.createRange();
    range.selectNodeContents(label);
    const text = range.getBoundingClientRect();
    const contentRight =
      option.getBoundingClientRect().right -
      Number.parseFloat(getComputedStyle(option).paddingRight);
    return {
      clipped: text.right > label.getBoundingClientRect().right,
      remaining: Math.min(contentRight, indicator.getBoundingClientRect().left) - text.right,
    };
  });
  expect(space.clipped).toBe(false);
  expect(space.remaining).toBeGreaterThanOrEqual(1);
});

test('两级选项在窄屏可用且沿用无障碍与弹层几何', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/profile');
  const field = page.getByRole('combobox', { name: '职位类别', exact: true });
  await field.scrollIntoViewIfNeeded();
  const triggerBox = await field.boundingBox();
  await field.click();
  // 仅展示一级，已选值直接进入细分；返回到大类后可再次进入。
  await expect(page.getByRole('listbox')).toHaveCount(1);
  await page.getByRole('option', { name: '返回职位类别', exact: true }).click();
  await page.getByRole('option', { name: '研发', exact: true }).click();
  const popup = page.getByRole('listbox', { name: '职位类别：研发' });
  await expect(page.getByRole('listbox')).toHaveCount(1);
  await expect(popup.getByRole('option')).toHaveText(['返回职位类别', ...subfamilyOptions('研发')]);
  const popupBox = await popup.boundingBox();
  expect(Math.abs((popupBox?.x ?? 0) - (triggerBox?.x ?? 0))).toBeLessThanOrEqual(1);
  expect(Math.abs((popupBox?.width ?? 0) - (triggerBox?.width ?? 0))).toBeLessThanOrEqual(1);
  expect(popupBox?.x).toBeGreaterThanOrEqual(0);
  expect((popupBox?.x ?? 0) + (popupBox?.width ?? 0)).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const axe = await new AxeBuilder({ page })
    .include('[data-authored-select-content]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(axe.violations).toEqual([]);
  await page.screenshot({
    path: test.info().outputPath('category-mobile.png'),
    animations: 'disabled',
  });
  await page.getByRole('option', { name: '算法', exact: true }).press('Enter');
  await expect(field).toHaveText('研发 / 算法');
  await expect(field).toBeFocused();
  await field.click();
  await expect(popup.getByRole('option', { name: '算法', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('option', { name: '研发', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(field).toHaveText('研发 / 算法');
  const closedAxe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(closedAxe.violations).toEqual([]);
});

test('类别与细分一起保存回读，不限不影响资格或意向岗位', async ({ page }) => {
  await page.goto('/profile');
  const field = page.getByRole('combobox', { name: '职位类别', exact: true });
  const intended = page.getByRole('textbox', { name: '意向岗位', exact: true });
  await intended.fill('大模型算法工程师');
  await page.getByLabel('毕业届别（年份）', { exact: true }).fill('2027');
  // 1、依次验证具体细分及不限；使用隔离 API 的真实保存和版本回读。
  for (const [family, subfamily] of [
    ['研发', '算法'],
    ['工艺', '电芯工艺'],
    ['研发', '芯片设计'],
    ['产品', '不限'],
  ] as const) {
    await field.click();
    await page.getByRole('option', { name: family, exact: true }).click();
    await page.getByRole('option', { name: subfamily, exact: true }).click();
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/profile') && response.request().method() === 'PATCH',
    );
    await page.getByRole('button', { name: '保存简历', exact: true }).click();
    const response = await saved;
    expect(response.ok()).toBe(true);
    await expect(page.getByRole('status').filter({ hasText: '已保存' })).toBeVisible();
    const command = response.request().postDataJSON() as { profileId: string };
    const persisted = await page.request.get(`/api/profile?profile=${command.profileId}`);
    const payload = (await persisted.json()) as {
      data: {
        detail: {
          current: {
            effective: {
              targetRoles: string[];
              intendedRoles: string[];
              matchingConstraints: { targetSubfamily: string | null; graduationYear: number };
            };
          };
        };
      };
    };
    expect(payload.data.detail.current.effective).toMatchObject({
      targetRoles: [family],
      intendedRoles: ['大模型算法工程师'],
      matchingConstraints: {
        targetSubfamily: subfamily === '不限' ? null : subfamily,
        graduationYear: 2027,
      },
    });
    await expect(field).toHaveText(`${family} / ${subfamily}`);
    await expect(intended).toHaveValue('大模型算法工程师');
  }
});
