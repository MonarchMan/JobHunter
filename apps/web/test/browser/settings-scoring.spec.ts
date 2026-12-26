import { expect, test } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { webSettingsMutationSchema, webSettingsSchema } from '@jobhunter/recruitment/contracts/web';

/** 校验设置响应并读取持久化的评分开关，避免用未经检查的测试数据断言。 */
async function storedScoring(response: { json(): Promise<unknown> }): Promise<boolean> {
  // 1. 复用生产边界 Schema，确保测试读取的是布尔配置而非字符串或缺失字段。
  const body = (await response.json()) as { data: unknown };
  const { rulesEnabled, modelEnabled } = webSettingsSchema.parse(body.data).matchingAutomation;
  return rulesEnabled || modelEnabled;
}

for (const width of [1600, 1280, 390]) {
  test(`automatic scoring switch persists its checked value at ${String(width)}px`, async ({
    page,
  }) => {
    // 1. 在隔离夹具中验证 UI、提交值与重载值，不触发真实来源同步。
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/settings');
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width);
    await expect(page.getByText(/修改后请点击“保存设置”/)).toHaveCount(0);
    await expect(page.locator('input[type="time"]')).toHaveCount(0);
    const frequencyBox = await page
      .getByRole('combobox', { name: '同步频率', exact: true })
      .boundingBox();
    const timeBox = await page.getByRole('group', { name: '执行时间', exact: true }).boundingBox();
    if (!frequencyBox || !timeBox) throw new Error('同步时间控件未显示');
    expect(frequencyBox.height).toBe(32);
    expect(timeBox.height).toBe(32);
    if (width >= 1100) expect(timeBox.y).toBeCloseTo(frequencyBox.y, 0);
    const sync = page.getByRole('switch', { name: '定时同步职位', exact: true });
    const wasSyncEnabled = await sync.isChecked();
    await sync.check();
    const frequency = page.getByRole('combobox', { name: '同步频率', exact: true });
    await frequency.click();
    await page.getByRole('option', { name: '每周', exact: true }).click();
    const monday = page.getByRole('option', { name: '周一', exact: true });
    const text = monday.locator('span').first();
    if (width >= 1100) {
      // 星期子菜单按两字标签、图标和内边距定宽，只有单面板需要额外容纳返回入口。
      const days = page.getByRole('listbox', { name: '同步频率：每周' });
      await expect(days).toBeVisible();
      const dayBox = await days.boundingBox();
      const labelBox = await text.boundingBox();
      if (!dayBox || !labelBox) throw new Error('星期选项未显示');
      expect(dayBox.width - labelBox.width).toBeLessThanOrEqual(48);
      await page.screenshot({
        path: test.info().outputPath('weekly-menu.png'),
        animations: 'disabled',
      });
    }
    expect(
      await text.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const option = element.closest('[role="option"]');
        return (
          option !== null &&
          range.getBoundingClientRect().right <= option.getBoundingClientRect().right - 20
        );
      }),
    ).toBe(true);
    await monday.click();
    await expect(frequency).toContainText('每周一');
    await frequency.click();
    if (width === 390)
      await page.getByRole('option', { name: '返回同步频率', exact: true }).click();
    await page.getByRole('option', { name: '每天', exact: true }).click();
    await sync.setChecked(wasSyncEnabled);
    const workflow = await page
      .getByRole('region', { name: '工作流偏好', exact: true })
      .boundingBox();
    const mailbox = await page.getByRole('region', { name: '邮箱连接', exact: true }).boundingBox();
    const directory = await page.getByRole('navigation', { name: '设置分区' }).boundingBox();
    if (!workflow || !mailbox || !directory) throw new Error('设置分区与目录未显示');
    expect(mailbox.x).toBeCloseTo(workflow.x, 0);
    expect(mailbox.width).toBeCloseTo(workflow.width, 0);
    expect(mailbox.y).toBeGreaterThan(workflow.y + workflow.height);
    if (width > 1024) {
      expect(directory.x + directory.width).toBeLessThan(workflow.x);
    } else {
      expect(directory.width).toBeCloseTo(workflow.width, 0);
    }
    const scoring = page.getByRole('switch', { name: /^同步后自动评分/ });
    const advice = page.getByRole('switch', { name: /^自动生成求职建议/ });
    const rules = page.getByRole('switch', { name: '规则评分', exact: true });
    const model = page.getByRole('switch', { name: '模型评分', exact: true });
    await expect(page.getByRole('switch', { name: '自动执行职位理解' })).toHaveCount(0);
    await expect(page.getByRole('switch', { name: '记住筛选条件' })).toHaveAccessibleDescription(
      '下次打开职位页时恢复上次筛选。',
    );
    const save = page.getByRole('button', { name: '保存设置', exact: true });
    for (const enabled of [false, true]) {
      const before = await page.request.get('/api/settings');
      const persistedBefore = await storedScoring(before);
      if (enabled) {
        await scoring.focus();
        await scoring.press('Space');
      } else await scoring.setChecked(enabled);
      await expect(scoring).toBeChecked({ checked: enabled });
      if (enabled) {
        await expect(rules).toBeChecked();
        await expect(model).toBeChecked();
      } else {
        await expect(rules).toBeHidden();
        await expect(model).toBeHidden();
      }
      // 建议开关独立于评分开关，任何评分状态下都可切换。
      await expect(advice).toBeEnabled();
      const unsaved = await page.request.get('/api/settings');
      expect(await storedScoring(unsaved)).toBe(persistedBefore);
      // 初始评分可能已关闭，实际修改一项偏好后才会提交工作流。
      if (persistedBefore === enabled) await page.getByLabel('记住筛选条件').click();
      const responsePromise = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/settings') && response.request().method() === 'PATCH',
      );
      await save.click();
      const response = await responsePromise;
      expect(webSettingsMutationSchema.parse(response.request().postDataJSON())).toMatchObject({
        automaticRuleScoringEnabled: enabled,
        automaticModelScoringEnabled: enabled,
      });
      expect(response.ok()).toBe(true);
      expect(await storedScoring(response)).toBe(enabled);
      // 2. 重新读取持久设置，排除仅本地状态更新造成的假成功。
      await page.reload();
      await expect(scoring).toBeChecked({ checked: enabled });
      const stored = await page.request.get('/api/settings');
      expect(await storedScoring(stored)).toBe(enabled);
    }
    // 3. 保存失败时保留本地选择，但持久配置不能伪装为已成功修改。
    await page.route('**/api/settings', async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue();
      await route.fulfill({
        status: 503,
        json: { error: { message: '测试：暂时无法保存设置。' } },
      });
    });
    await rules.uncheck();
    await expect(scoring).toBeChecked();
    // 最后一项关闭时两个子选项收起，通过总开关确认结果。
    await model.click();
    await advice.check();
    await save.click();
    await expect(page.getByRole('region', { name: '通知', exact: true })).toContainText(
      '测试：暂时无法保存设置。',
    );
    await expect(scoring).not.toBeChecked();
    await expect(advice).toBeChecked();
    await expect(save).toBeEnabled();
    await page.unroute('**/api/settings');
    page.once('dialog', (dialog) => void dialog.accept());
    await page.reload();
    await expect(scoring).toBeChecked();
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({
      path: test.info().outputPath(`settings-scoring-${String(width)}.png`),
      fullPage: true,
    });
  });
}

for (const width of [1280, 320]) {
  test(`设置目录支持分区直达、后退并保留草稿（${String(width)}px）`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/settings#settings-runtime');
    const nav = page.getByRole('navigation', { name: '设置分区' });
    const runtimeLink = nav.getByRole('link', { name: '运行设置' });
    if (width > 1024) {
      await expect(nav).toHaveCSS('width', '128px');
      await expect(runtimeLink).toHaveCSS('font-size', '13px');
      await expect(page.locator('#settings-content')).toHaveCSS('width', '900px');
    }
    await expect(runtimeLink).toHaveAttribute('aria-current', 'location');
    const limit = page.getByLabel('每次采集批数');
    const saved = await limit.inputValue();
    const shortcut = nav.getByRole('button', { name: '快捷保存设置' });
    const save = page.getByRole('button', { name: '保存设置', exact: true });
    await expect(save).toBeDisabled();
    await expect(shortcut).toHaveCount(0);
    await limit.fill('17');
    await expect(shortcut).toBeVisible({ visible: width > 1024 });
    await expect(save).toBeEnabled();
    await limit.fill(saved);
    await expect(shortcut).toHaveCount(0);
    await expect(save).toBeDisabled();
    await limit.fill('17');

    // 1、仅在当前文档定位，分区切换保留尚未保存的采集批数。
    await nav.getByRole('link', { name: '数据管理' }).click();
    await expect(nav.getByRole('link', { name: '数据管理' })).toHaveAttribute(
      'aria-current',
      'location',
    );
    await expect(page.getByRole('heading', { name: '数据管理', exact: true })).toBeInViewport();
    await page.goBack();
    await expect(runtimeLink).toHaveAttribute('aria-current', 'location');
    await expect(limit).toHaveValue('17');
    const panel = page.locator('#settings-maintenance');
    const bounds = await panel.boundingBox();
    const button = await save.boundingBox();
    if (!bounds || !button) throw new Error('页面底部缺少保存入口');
    expect(button.y).toBeGreaterThan(bounds.y + bounds.height);
    expect(button.x + button.width / 2).toBeCloseTo(bounds.x + bounds.width / 2, 0);

    // 2、回到工作流后鼠标或触控滚动到邮箱，目录同样跟随实际阅读位置。
    await nav.getByRole('link', { name: '工作流偏好' }).click();
    await expect(nav.getByRole('link', { name: '工作流偏好' })).toHaveAttribute(
      'aria-current',
      'location',
    );
    await page.locator('#settings-mailbox').evaluate((section) => {
      section.scrollIntoView();
    });
    await expect(nav.getByRole('link', { name: '邮箱连接' })).toHaveAttribute(
      'aria-current',
      'location',
    );
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width);
  });
}

test('底部保存采集设置，测试模型仍可单独执行', async ({ page }) => {
  await page.goto('/settings');
  const settings = page.getByRole('region', { name: '运行设置' });
  const collection = settings.getByRole('group', { name: '平台采集', exact: true });
  const official = settings
    .getByRole('group', { name: '公司官网采集' })
    .getByLabel('最小请求间隔（秒）');
  const platformInterval = await collection.getByLabel('默认请求间隔（秒）').inputValue();
  await official.fill('30.125');
  const notifications = page.getByRole('region', { name: '通知', exact: true });
  await expect(settings.getByRole('combobox', { name: '平台连接浏览器' })).toBeVisible();
  await expect(settings.getByLabel('同时运行的网络任务上限')).toBeVisible();
  await expect(page.getByRole('switch', { name: '自动清理' })).toBeVisible();
  await expect(page.getByRole('button', { name: '立即备份' })).toBeVisible();
  const batches = collection.getByLabel('每次采集批数');
  const next = (await batches.inputValue()) === '3' ? '4' : '3';
  await batches.fill(next);
  await expect(settings.getByRole('button', { name: '保存', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '保存设置', exact: true }).click();
  await expect(notifications).toContainText('已保存');
  await page.reload();
  await expect(batches).toHaveValue(next);
  await expect(official).toHaveValue('30.125');
  await expect(collection.getByLabel('默认请求间隔（秒）')).toHaveValue(platformInterval);
  await expect(settings.getByLabel('API 密钥')).toHaveValue('');
  await settings.getByRole('button', { name: '连接测试' }).click();
  await expect(notifications).toContainText('连接成功');
});
