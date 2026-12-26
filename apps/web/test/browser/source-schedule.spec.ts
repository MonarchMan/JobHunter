import { expect, test } from '@playwright/test';

test.describe('禁用渠道的开关说明', () => {
  test.use({ hasTouch: true });

  test('仅启用渠道开关在悬停一秒、键盘聚焦或触屏点按时提示原因', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/sources?q=滴滴&pageSize=3&pageRows=3');
    await page.getByRole('button', { name: '滴滴渠道设置' }).click();
    const drawer = page.getByRole('dialog', { name: '滴滴 · 渠道设置' });
    await drawer.getByRole('button', { name: '实习', exact: true }).click();
    const channel = drawer.getByRole('switch', { name: '启用渠道' });
    const schedule = drawer.getByRole('switch', { name: '定时同步' });
    const tooltip = drawer.getByRole('tooltip');
    const reason = '请在工作流偏好中切换至实习';
    await expect(drawer.getByText(/当前同步|工作流偏好/)).toHaveCount(0);
    await expect(channel).toBeDisabled();
    await expect(channel).toHaveAccessibleDescription(reason);
    await expect(schedule).toBeDisabled();
    const checked = await channel.isChecked();
    // 冻结计时器，分别验证一秒前后和切换到定时同步后的提示状态。
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 100));
    await expect(tooltip).toBeHidden();
    await channel.hover();
    await expect(channel).toHaveCSS('cursor', 'pointer');
    await page.clock.runFor(999);
    await expect(tooltip).toBeHidden();
    await page.clock.runFor(1);
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toHaveText(reason);
    await page.screenshot({ path: testInfo.outputPath('disabled-switch.png') });
    await schedule.hover();
    await expect(schedule).toHaveCSS('cursor', 'default');
    await page.clock.runFor(1500);
    await expect(tooltip).toBeHidden();
    await expect(schedule).not.toHaveAttribute('data-tooltip');
    await expect(schedule).not.toHaveAttribute('title');
    await page.clock.resume();
    await drawer.getByRole('heading', { name: '同步计划' }).hover();
    await expect(tooltip).toBeHidden();

    await page.keyboard.press('Shift');
    await channel.focus();
    await expect(tooltip).toBeVisible();
    await page.keyboard.press('Space');
    expect(await channel.isChecked()).toBe(checked);
    await page.keyboard.press('Escape');
    await expect(tooltip).toBeHidden();
    await expect(drawer).toBeVisible();
    await channel.blur();
    // 真实点按禁用控件，不借助 Playwright 的启用检查。
    const box = await channel.boundingBox();
    if (!box) throw new Error('启用渠道开关不可见');
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(tooltip).toHaveText(reason);
    await drawer.getByRole('heading', { name: '同步计划' }).tap();
    await expect(tooltip).toBeHidden();
    await expect(drawer.getByRole('button', { name: '保存', exact: true })).toBeDisabled();
    await drawer.getByRole('button', { name: '校招', exact: true }).click();
    await expect(channel).toBeEnabled();
    await expect(channel).not.toHaveAttribute('data-tooltip');
  });
});

test('edits a source schedule with weekly controls and restores global settings', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 900 });
  // 行业扩展会改变公司分页位置，计划测试不依赖固定页号。
  await page.goto('/sources?pageSize=30&pageRows=30');
  const card = page
    .locator('[data-company-source-card]')
    .filter({ has: page.getByRole('heading', { name: '腾讯', exact: true }) });
  const pagination = page.getByRole('navigation', { name: '招聘来源分页' });
  await expect(pagination).toBeVisible();
  const pageLinks = await pagination.getByRole('link').evaluateAll((links) =>
    links.flatMap((link) => {
      const href = link.getAttribute('href');
      return href && !link.hasAttribute('aria-current') ? [href] : [];
    }),
  );
  for (const href of pageLinks) {
    if (await card.count()) break;
    await page.goto(href);
    await expect(pagination).toBeVisible();
  }
  const channel = card.getByRole('combobox', { name: '腾讯招聘渠道', exact: true });
  await channel.click();
  await page.getByRole('option', { name: '校招', exact: true }).click();
  await expect(card.getByRole('button', { name: '设置 腾讯 的同步计划' })).toHaveCount(0);
  await card.getByRole('button', { name: '详情', exact: true }).click();
  const details = page.getByRole('dialog', { name: '官网来源详情' });
  await expect(details.getByRole('button')).toHaveCount(1);
  await details.getByRole('button', { name: '关闭详情' }).click();
  const settings = card.getByRole('button', { name: '腾讯渠道设置' });
  await settings.click();
  const dialog = page.getByRole('dialog', { name: '腾讯 · 渠道设置' });
  await expect(dialog).toBeVisible();
  const save = dialog.getByRole('button', { name: '保存', exact: true });
  const interval = dialog.getByRole('spinbutton', { name: '请求间隔' });
  const pageSize = dialog.getByRole('spinbutton', { name: '每页职位数' });
  const originalInterval = await interval.inputValue();
  await expect(pageSize).toHaveValue('100');
  await expect(save).toBeDisabled();
  await expect(dialog.getByRole('combobox', { name: '物理来源' })).toHaveCount(0);
  await dialog.getByRole('combobox', { name: '同步频率' }).click();
  await dialog.getByRole('option', { name: '每周', exact: true }).click();
  await dialog.getByRole('combobox', { name: '执行星期', exact: true }).click();
  await dialog.getByRole('option', { name: '周三', exact: true }).click();
  await expect(dialog.getByText('时区：北京时间', { exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: '选择执行时间', exact: true }).click();
  const timePanel = page.getByRole('dialog', { name: '选择执行时间', exact: true });
  await timePanel
    .getByRole('group', { name: '小时', exact: true })
    .getByRole('button', { name: '09', exact: true })
    .click();
  await timePanel
    .getByRole('group', { name: '分钟', exact: true })
    .getByRole('button', { name: '45', exact: true })
    .click();
  await expect(dialog.getByRole('textbox', { name: '执行时间', exact: true })).toHaveValue('09:45');
  await dialog.getByRole('button', { name: '选择执行时间', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(timePanel).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await interval.fill('6.125');
  await pageSize.fill('42');
  await dialog.screenshot({ path: testInfo.outputPath('mobile.png') });
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' && response.url().includes('/api/sources/'),
  );
  await save.click();
  expect((await saved).ok()).toBe(true);
  await expect(dialog).toHaveCount(0);
  await expect(card.getByText('每周三 09:45', { exact: true })).toBeVisible();
  await page.reload();
  await channel.click();
  await page.getByRole('option', { name: '校招', exact: true }).click();
  await expect(card.getByText('每周三 09:45', { exact: true })).toBeVisible();
  await settings.click();
  await expect(dialog).toBeVisible();
  await expect(pageSize).toHaveValue('42');
  await expect(interval).toHaveValue('6.125');
  await dialog.getByRole('button', { name: '关闭渠道设置' }).click();
  await expect(settings).toBeFocused();
  await settings.click();
  const reset = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' && response.url().includes('/api/sources/'),
  );
  await dialog.getByRole('button', { name: '恢复全局同步计划' }).click();
  await dialog.getByRole('button', { name: '恢复默认采集设置' }).click();
  await expect(interval).toHaveValue(originalInterval);
  await expect(pageSize).toHaveValue('100');
  await save.click();
  expect((await reset).ok()).toBe(true);
  await expect(card.getByText('每天 03:00', { exact: true })).toBeVisible();
});

test('渠道共用计划、来源独立采集，切换和保存失败保留草稿', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/sources?q=滴滴&pageSize=9&pageRows=3');
  const card = page
    .locator('[data-company-source-card]')
    .filter({ has: page.getByRole('heading', { name: '滴滴', exact: true }) });
  const trigger = card.getByRole('button', { name: '滴滴渠道设置' });
  const drawer = page.getByRole('dialog', { name: '滴滴 · 渠道设置' });
  await trigger.click();
  await expect(drawer.getByRole('button', { name: '校招', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Escape');
  await card.getByRole('combobox', { name: '滴滴招聘渠道' }).click();
  await page.getByRole('option', { name: '校招' }).click();
  await card.getByRole('button', { name: '下一个物理来源' }).click();
  await trigger.click();
  const source = drawer.getByRole('combobox', { name: '物理来源' });
  const time = drawer.getByRole('textbox', { name: '执行时间' });
  const seconds = drawer.getByRole('spinbutton', { name: '请求间隔' });
  await expect(source).toContainText('滴滴未来精英');
  await page.route('**/api/sources/*/health', (route) =>
    route.fulfill({
      status: 202,
      json: { data: { kind: 'task' } },
    }),
  );
  await drawer.getByRole('button', { name: '健康检查 滴滴未来精英' }).click();
  await expect(drawer.getByRole('status')).toHaveText('健康检查任务已创建。');
  await expect(drawer.getByRole('spinbutton', { name: '每页职位数' })).toHaveCount(0);
  await time.fill('08:35');
  await seconds.fill('7');
  await source.click();
  await drawer.getByRole('option', { name: '滴滴校园招聘' }).click();
  await expect(drawer.getByRole('status')).toHaveCount(0);
  await expect(time).toHaveValue('08:35');
  await expect(seconds).toHaveValue('5');
  await seconds.fill('9');
  await drawer.getByRole('button', { name: '实习', exact: true }).click();
  await expect(drawer.getByRole('switch', { name: '启用渠道' })).toBeDisabled();
  await drawer.getByRole('button', { name: '校招', exact: true }).click();
  await expect(seconds).toHaveValue('9');
  await expect(time).toHaveValue('08:35');
  await page.screenshot({ path: testInfo.outputPath('wide.png') });
  const save = drawer.getByRole('button', { name: '保存', exact: true });
  await page.route(
    '**/api/sources/settings',
    (route) =>
      route.fulfill({
        status: 503,
        json: { error: { message: '暂时无法保存' } },
      }),
    { times: 1 },
  );
  await save.click();
  await expect(drawer.getByRole('alert')).toHaveText('暂时无法保存');
  await expect(seconds).toHaveValue('9');
  await page.keyboard.press('Escape');
  await drawer.getByRole('button', { name: '继续编辑' }).click();
  await source.click();
  await drawer.getByRole('option', { name: '滴滴未来精英' }).click();
  await expect(seconds).toHaveValue('7');
  await save.click();
  await expect(drawer).toHaveCount(0);
  await expect(card.getByText('每天 08:35')).toBeVisible();
  await card.getByRole('button', { name: '上一个物理来源' }).click();
  await expect(card.getByText('每天 08:35')).toBeVisible();
  await trigger.click();
  await expect(seconds).toHaveValue('9');
  await drawer.getByRole('button', { name: '恢复全局同步计划' }).click();
  await drawer.getByRole('button', { name: '恢复默认采集设置' }).click();
  await source.click();
  await drawer.getByRole('option', { name: '滴滴未来精英' }).click();
  await drawer.getByRole('button', { name: '恢复默认采集设置' }).click();
  await save.click();
  await expect(card.getByText('每天 03:00')).toBeVisible();
});

test('窄屏选择时间不会滚动抽屉，时分面板避开底部按钮', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/sources?q=百度&pageSize=3&pageRows=3');
  await page.getByRole('button', { name: '百度渠道设置' }).click();
  const drawer = page.getByRole('dialog', { name: '百度 · 渠道设置' });
  const trigger = drawer.getByRole('button', { name: '选择执行时间' });
  // 先定位到时间按钮，单独检查展开面板是否带动外层滚动。
  await trigger.focus();
  const top = await trigger.evaluate((element) => element.getBoundingClientRect().top);
  await trigger.press('Enter');
  const panel = drawer.getByRole('dialog', { name: '选择执行时间' });
  await expect(panel).toBeInViewport({ ratio: 1 });
  const box = await panel.boundingBox();
  const save = await drawer.getByRole('button', { name: '保存' }).boundingBox();
  if (!box || !save) throw new Error('时间面板或保存按钮不可见');
  expect(box.y + box.height).toBeLessThan(save.y);
  expect(await trigger.evaluate((element) => element.getBoundingClientRect().top)).toBeCloseTo(top);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(drawer.getByRole('textbox', { name: '执行时间' })).toBeFocused();
});

test('小屏渠道设置可校验页长、切换定时同步和放弃草稿', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/sources?q=百度&pageSize=3&pageRows=3');
  const trigger = page.getByRole('button', { name: '百度渠道设置', exact: true });
  await trigger.click();
  const drawer = page.getByRole('dialog', { name: '百度 · 渠道设置' });
  const frequency = drawer.getByRole('combobox', { name: '同步频率' });
  const toggle = drawer.getByRole('switch', { name: '定时同步' });
  await toggle.click();
  await expect(frequency).toHaveCount(0);
  await toggle.click();
  const save = drawer.getByRole('button', { name: '保存', exact: true });
  await expect(save).toBeDisabled();
  const interval = drawer.getByRole('spinbutton', { name: '请求间隔' });
  const size = drawer.getByRole('spinbutton', { name: '每页职位数' });
  await expect(interval).toHaveValue('5');
  await expect(size).toHaveValue('20');
  await expect(drawer.locator('input[type=number][placeholder]')).toHaveCount(0);
  await interval.fill('0.001');
  await expect(drawer.getByText(/请求间隔至少为/)).toBeVisible();
  await interval.blur();
  await expect(interval).toHaveValue('5');
  await interval.clear();
  await interval.blur();
  await size.clear();
  await size.blur();
  await expect(interval).toHaveValue('5');
  await expect(size).toHaveValue('20');
  await expect(save).toBeDisabled();
  await frequency.click();
  await drawer.getByRole('option', { name: '间隔执行' }).click();
  const minute = drawer.getByRole('combobox', { name: '执行分钟' });
  await expect(minute).toBeVisible();
  expect((await frequency.boundingBox())?.y).toEqual((await minute.boundingBox())?.y);
  await size.fill('21');
  await expect(drawer.getByRole('alert')).toContainText('1 至 20');
  await save.click();
  await expect(size).toBeFocused();
  await size.fill('15');
  await expect(drawer.getByRole('alert')).toHaveCount(0);
  expect(
    await drawer.evaluate(
      (d) => d.scrollWidth <= d.clientWidth && d.clientWidth === window.innerWidth,
    ),
  ).toBe(true);
  await drawer.screenshot({ path: testInfo.outputPath('small.png') });
  await drawer.getByRole('button', { name: '取消' }).click();
  await drawer.getByRole('button', { name: '放弃修改' }).click();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(size).toHaveValue('20');
  await expect(frequency).toContainText('每天');
});
