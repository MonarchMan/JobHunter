import { expect, test, type Locator } from '@playwright/test';

const pickerUrl = '**/api/profile/resume?pick=1';
const prepareUrl = '**/api/profile/resume?prepare=1';
const localFile = {
  id: '018f0000-0000-7000-8000-000000000710',
  name: '本机文件.pdf',
  size: 1234,
};

// 所有用例在进入页面前拦截本机选择请求，避免打开真实的系统文件窗口。
test.beforeEach(async ({ page }) => {
  await page.route(prepareUrl, (route) => route.fulfill({ status: 204 }));
  await page.route(pickerUrl, (route) => route.fulfill({ json: { data: localFile } }));
});

/** 模拟浏览器拖入一个 PDF，也允许传入空字符串验证空文件拦截。 */
async function dropResume(dropzone: Locator, name: string, content: string): Promise<void> {
  await dropzone.drop({
    files: { name, mimeType: 'application/pdf', buffer: Buffer.from(content) },
  });
}

test('首次导入时可用空格键从导入区选择简历并启用生成资料按钮', async ({ page }) => {
  await page.goto('/my?profile=018f0000-0000-7000-8000-000000000999');
  const card = page.getByRole('region', { name: '导入简历' });
  const submit = card.getByRole('button', { name: '导入并生成资料', exact: true });
  await expect(submit).toBeVisible();
  await expect(submit).toBeDisabled();
  const dropzone = card.locator('button[data-resume-dropzone]');
  await expect(dropzone).toHaveAccessibleName('点击选择或拖入简历');
  await expect(card.locator('input[type=file]')).toHaveCount(0);
  await expect(card.getByText(/^(本机选择|浏览器上传)$/u)).toHaveCount(0);
  const prepared = page.waitForResponse(prepareUrl);
  await dropzone.focus();
  await prepared;
  await expect(dropzone).toHaveAccessibleName('点击选择或拖入简历');
  await dropzone.press('Space');
  await expect(dropzone).toContainText(localFile.name);
  await expect(dropzone).toHaveAccessibleName(localFile.name);
  await expect(submit).toBeEnabled();
});

test('导入区拒绝空文件，拖入简历可替换回车选中的本机文件并上传', async ({ page }) => {
  await page.goto('/my');
  const card = page.getByRole('region', { name: '导入简历' });
  const dropzone = card.locator('button[data-resume-dropzone]');
  const submit = card.getByRole('button', { name: '解析覆盖', exact: true });
  // 1、已有资料时始终展示覆盖入口，未选择文件或文件无效时禁用。
  await expect(submit).toBeVisible();
  await expect(submit).toBeDisabled();
  // 1.a、手机和桌面都让解析按钮与标题水平对齐，文件选择区单独占满下一行。
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const [titleBox, buttonBox, dropzoneBox] = await Promise.all([
      controlBounds(card.getByRole('heading', { name: '导入简历' })),
      controlBounds(submit),
      controlBounds(dropzone),
    ]);
    expect(buttonBox.x).toBeGreaterThan(titleBox.x + titleBox.width);
    expect(
      Math.abs(buttonBox.y + buttonBox.height / 2 - (titleBox.y + titleBox.height / 2)),
    ).toBeLessThan(1);
    expect(buttonBox.x + buttonBox.width).toBeCloseTo(dropzoneBox.x + dropzoneBox.width, 0);
    expect(dropzoneBox.y).toBeGreaterThan(buttonBox.y + buttonBox.height);
  }
  await dropResume(dropzone, 'empty.pdf', '');
  await expect(card.getByRole('alert')).toContainText('文件为空');
  await expect(submit).toBeDisabled();
  // 2、本机选择和拖入共用选择区，最后拖入的文件覆盖本机选择。
  await dropzone.press('Enter');
  await expect(dropzone).toContainText(localFile.name);
  await expect(card.getByRole('alert')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  const fileName = '求职简历-软件工程师-作品集与项目经历.pdf';
  await dropResume(dropzone, fileName, 'resume-fixture');
  await expect(card.getByText(fileName)).toBeVisible();
  await expect(card.getByRole('alert')).toHaveCount(0);
  await expect(submit).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  // 3、截取上传请求核对实际文件与画像字段，成功后恢复待选择状态。
  const profileId = await card.locator('input[name=profileId]').inputValue();
  await page.route('**/api/profile/resume', async (route) => {
    const body = route.request().postDataBuffer()?.toString('utf8');
    expect(body).toContain('name="file"');
    expect(body).toContain('resume-fixture');
    expect(body).toContain('name="profileId"');
    expect(body).toContain(profileId);
    expect(body).not.toContain('selectionId');
    expect(body).not.toContain(localFile.id);
    await route.fulfill({ json: { data: { document: { parseStatus: 'parsed' }, task: null } } });
  });
  await submit.click();
  await expect(submit).toBeVisible();
  await expect(submit).toBeDisabled();
  await expect(dropzone).toContainText('点击选择或拖入简历');
});

test('本机选择取消时保留原文件，确认后只提交本机选择标识', async ({ page }) => {
  // 首次点击取消，后续点击使用默认的本机文件响应。
  await page.route(pickerUrl, (route) => route.fulfill({ json: { data: null } }), { times: 1 });
  await page.goto('/my');
  const card = page.getByRole('region', { name: '导入简历' });
  const dropzone = card.locator('button[data-resume-dropzone]');
  const submit = card.getByRole('button', { name: '解析覆盖' });
  await dropResume(dropzone, '原文件.pdf', 'previous-upload');
  await Promise.all([
    page.waitForResponse(pickerUrl),
    dropzone.click({ position: { x: 8, y: 8 } }),
  ]);
  await expect(dropzone).toBeEnabled();
  await expect(dropzone).toContainText('原文件.pdf');
  await expect(submit).toBeEnabled();
  await dropzone.click();
  await expect(dropzone).toContainText(localFile.name);
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await card.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await card.screenshot({ path: test.info().outputPath(`import-${String(width)}.png`) });
  }
  await page.route('**/api/profile/resume', async (route) => {
    const body = route.request().postDataBuffer()?.toString();
    expect(body).toContain('name="selectionId"');
    expect(body).toContain(localFile.id);
    expect(body).not.toContain('name="file"');
    expect(body).not.toContain('previous-upload');
    expect(body).not.toContain(localFile.name);
    await route.fulfill({ json: { data: { document: { parseStatus: 'parsed' }, task: null } } });
  });
  await submit.click();
  await expect(dropzone).toContainText('点击选择或拖入简历');
  await expect(submit).toBeDisabled();
});

test('我的页直接显示简历导入和当前简历，不重复显示画像切换区', async ({ page }) => {
  await page.goto('/my');
  await expect(page.getByRole('navigation', { name: '我的页面分区' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '导入简历' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '个人资料', exact: true })).toHaveCount(1);
  await expect(
    page.getByRole('navigation', { name: '我的页面分区' }).getByRole('heading', { level: 1 }),
  ).toHaveCSS('font-size', '16px');
  await expect(page.getByRole('combobox', { name: '选择画像' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '查看', exact: true })).toHaveCount(0);
  await expect(page.locator('[data-profile-overview]')).toBeVisible();
  await expect(page.getByRole('button', { name: '编辑简历' })).toHaveCount(0);
  await expect(page.locator('[data-resume-editor]')).toBeVisible();
  // 默认夹具包含教育经历，姓名在首次手动编辑前可为空。
  await expect(
    page.locator('[data-resume-editor]').getByLabel('学校', { exact: true }).first(),
  ).not.toHaveValue('');
});

test('离开个人资料前保护未保存的简历，切换章节不打断编辑', async ({ page }) => {
  await page.goto('/my?tab=profile');
  const field = page.locator('[data-resume-editor]').getByLabel('姓名', { exact: true });
  const original = await field.inputValue();
  const warnings: string[] = [];
  page.on('dialog', (dialog) => {
    warnings.push(dialog.type());
    void dialog.dismiss();
  });
  await field.fill('未保存的姓名');
  await page.locator('[data-resume-edit-outline]').getByRole('link', { name: '求职意向' }).click();
  expect(warnings).toEqual([]);
  const progress = page.getByRole('link', { name: '应聘进展', exact: true });
  await progress.click();
  expect(warnings).toEqual(['confirm']);
  await page.getByRole('button', { name: '导出', exact: true }).click();
  expect(warnings).toEqual(['confirm', 'confirm']);
  await expect(field).toHaveValue('未保存的姓名');
  await field.fill(original);
  await progress.click();
  await expect(page).toHaveURL(/tab=applications/u);
  expect(warnings).toEqual(['confirm', 'confirm']);
});

test('简历章节直达链接定位到求职意向', async ({ page }) => {
  await page.goto('/my?tab=profile#resume-intention');
  await expect(page.locator('#resume-intention')).toBeInViewport();
  await expect(page.getByRole('button', { name: '编辑简历' })).toHaveCount(0);
});

/** 非空的控件边界，用于比较响应式布局的实际尺寸。 */
type ControlBounds = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;

/** 读取实际控件边界，布局缺失时给出明确的测试失败。 */
async function controlBounds(control: Locator): Promise<ControlBounds> {
  const bounds = await control.boundingBox();
  if (!bounds) throw new Error('操作栏控件不可见，无法验证布局。');
  return bounds;
}

test('我的页简历操作栏不遮挡移动导航，并随可用宽度切换单双行', async ({ page }) => {
  // 1、在同一页面依次调整视口，覆盖手机、断点两侧及桌面布局。
  await page.goto('/my');
  const actions = page.locator('[data-resume-editor-actions]');
  const navigation = page.getByRole('navigation', { name: '主导航' });
  const controls = [
    actions.getByRole('combobox', { name: '简历模板' }),
    actions.getByRole('button', { name: '导出', exact: true }),
    actions.getByRole('button', { name: '预览', exact: true }),
    actions.getByRole('button', { name: '保存简历', exact: true }),
  ] as const;
  for (const width of [320, 390, 499, 500, 574, 600, 601, 700, 701, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await actions.scrollIntoViewIfNeeded();
    const boxes = await Promise.all([
      controlBounds(controls[0]),
      controlBounds(controls[1]),
      controlBounds(controls[2]),
      controlBounds(controls[3]),
    ]);
    const [templateBox, exportBox, previewBox, saveBox] = boxes;
    // 2、所有尺寸下保持触控高度与单行文字，不允许页面或控件横向溢出。
    for (const box of boxes) {
      // 吸底控件的视口坐标相减会产生亚像素舍入误差，仍校验到千分之一像素。
      expect(box.height).toBeCloseTo(44, 3);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    for (const control of controls) {
      expect(await control.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    // 3、极窄屏使用等宽双列，截图所示宽度及较宽视口保持同一行。
    if (width < 500) {
      expect(
        Math.max(...boxes.map((box) => box.width)) - Math.min(...boxes.map((box) => box.width)),
      ).toBeLessThanOrEqual(1);
      expect(templateBox.y).toBe(exportBox.y);
      expect(previewBox.y).toBe(saveBox.y);
      expect(previewBox.y).toBeGreaterThan(templateBox.y + templateBox.height);
      expect(templateBox.x).toBe(previewBox.x);
      expect(exportBox.x).toBe(saveBox.x);
    } else if (width <= 700 || width === 1280) {
      const tops = boxes.map((box) => box.y);
      expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
    }
    // 4、吸底位置必须以实际移动导航为边界，不能只把导航盖到操作栏之上。
    if (width <= 600) {
      const footer = await controlBounds(actions);
      const nav = await controlBounds(navigation);
      expect(footer.y + footer.height).toBeLessThanOrEqual(nav.y + 1);
    }
    if (width === 574) {
      await controls[3].click({ trial: true });
      const more = navigation.locator('summary', { hasText: '更多' });
      await more.click();
      await expect(navigation.getByRole('link', { name: '任务', exact: true })).toBeVisible();
      await more.press('Escape');
    }
    if (width === 390) {
      await actions.screenshot({ path: test.info().outputPath('profile-actions-mobile.png') });
    }
  }
});

test('窄屏模板选择、打开失败提示和预览仍然可用', async ({ page }) => {
  // 1、模板接口使用隔离失败响应，验证错误提示不会挤压任何操作。
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/my');
  const actions = page.locator('[data-resume-editor-actions]');
  const template = actions.getByRole('combobox', { name: '简历模板' });
  await template.click();
  await page.getByRole('option', { name: '简洁单页', exact: true }).click();
  await expect(template).toHaveText('简洁单页');
  await page.route('**/api/resume-drafts', (route) =>
    route.fulfill({
      status: 503,
      json: { error: { message: '暂时无法打开简历制作页，请稍后重试。' } },
    }),
  );
  await actions.getByRole('button', { name: '导出', exact: true }).click();
  await expect(actions.getByRole('alert')).toHaveText('暂时无法打开简历制作页，请稍后重试。');
  const errorBox = await controlBounds(actions.getByRole('alert'));
  const preview = actions.getByRole('button', { name: '预览', exact: true });
  const previewBox = await controlBounds(preview);
  expect(previewBox.y).toBeGreaterThanOrEqual(errorBox.y + errorBox.height);
  expect(previewBox.height).toBeCloseTo(44, 3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  // 2、预览打开与关闭恢复焦点，保留原有交互行为。
  await preview.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  // 2.a、窄屏关闭按钮保持红色正方形，避免全局文字按钮样式将其拉宽。
  const closeButton = page.getByRole('button', { name: '关闭预览', exact: true });
  const closeBounds = await controlBounds(closeButton);
  expect(closeBounds.width).toBe(36);
  expect(closeBounds.height).toBe(36);
  await expect(closeButton.locator('svg')).toBeVisible();
  const danger = await closeButton.evaluate((element) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--danger)';
    element.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  await expect(closeButton).toHaveCSS('color', danger);
  await closeButton.hover();
  await expect(closeButton).toHaveCSS('color', danger);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(preview).toBeFocused();
});
