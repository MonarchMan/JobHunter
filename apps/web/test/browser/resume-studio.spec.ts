import { expect, test, type Locator, type Page } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';

/** 在 iframe 的指定列表项行首测试退格，避免 Home 在不同系统上滚动页面或跳到整个编辑器开头。 */
async function placeCaretAtStart(item: Locator): Promise<void> {
  await item.evaluate((element) => {
    const selection = element.ownerDocument.getSelection();
    const range = element.ownerDocument.createRange();
    range.selectNodeContents(element);
    range.collapse(true);
    selection?.removeAllRanges();
    selection?.addRange(range);
  });
}

// 简历制作独占画像，避免核心流程的偏好修改污染初始草稿。
const profileId = '018f0000-0000-7000-8000-000000000621';
const studioTargetRoles = ['研发', '大模型应用实习生', 'Agent 实习生'];

/** 把独占画像恢复为本组用例的固定输入，避免前序画像写入改变新草稿快照。 */
async function restoreStudioTargetRoles(page: Page): Promise<void> {
  // 1、读取当前版本与 CSRF 令牌，用乐观锁仅恢复简历制作专用画像。
  const [profileResponse, csrfResponse] = await Promise.all([
    page.request.get(`/api/profile?profile=${profileId}`),
    page.request.get('/api/csrf'),
  ]);
  const profile = (await profileResponse.json()) as {
    data: { detail: { current: { id: string } } };
  };
  const csrf = (await csrfResponse.json()) as { data: { token: string } };
  const response = await page.request.patch('/api/profile', {
    headers: { 'x-jobhunter-csrf': csrf.data.token, origin: new URL(page.url()).origin },
    data: {
      kind: 'set',
      profileId,
      expectedVersionId: profile.data.detail.current.id,
      pointer: '/targetRoles',
      value: studioTargetRoles,
    },
  });
  expect(response.ok()).toBe(true);
}

test.describe('多模板简历制作', () => {
  test('自动保存排队时改回原值，刷新后仍保留最后的输入', async ({ page }) => {
    await page.goto(`/profile?profile=${profileId}`);
    // 先恢复画像再创建草稿，后续打开同一模板会保留首次快照。
    await restoreStudioTargetRoles(page);
    await page.getByRole('button', { name: '导出', exact: true }).click();
    await page.waitForURL(/\/resume-studio\//u);
    const name = page.locator('iframe').contentFrame().locator('[data-field="basicInfo.name"]');
    const status = page.locator('[data-resume-save-state]');
    await name.fill('原始候选人');
    await name.press('Tab');
    await expect(status).toHaveText('已保存');
    // 模拟前一次保存仍在网络中，下一次失焦时恰好改回服务端旧值。
    const pending = Promise.withResolvers<undefined>();
    const names: string[] = [];
    await page.route('**/api/resume-drafts/*', async (route) => {
      if (route.request().method() === 'PATCH') {
        const data = route.request().postDataJSON() as {
          content: { basicInfo: { name: string } };
        };
        names.push(data.content.basicInfo.name);
        if (names.length === 1) await pending.promise;
      }
      await route.continue();
    });
    try {
      await name.fill('临时候选人');
      await name.press('Tab');
      await expect.poll(() => names).toEqual(['临时候选人']);
      await name.fill('原始候选人');
      await name.press('Tab');
    } finally {
      pending.resolve(undefined);
    }
    await expect(status).toHaveText('已保存');
    await page.reload();
    await expect(name).toHaveText('原始候选人');
    expect(names).toEqual(['临时候选人', '原始候选人']);
  });

  test('导出失败后重试沿用原格式，恢复后下载 HTML', async ({ page }) => {
    await page.goto(`/profile?profile=${profileId}`);
    await restoreStudioTargetRoles(page);
    await page.getByRole('button', { name: '导出', exact: true }).click();
    await page.waitForURL(/\/resume-studio\//u);
    await page.route(
      '**/api/resume-drafts/*/exports',
      (route) => route.fulfill({ status: 503, json: { error: { message: '导出暂不可用' } } }),
      { times: 1 },
    );
    await page.getByRole('button', { name: '导出 HTML' }).click();
    const status = page.locator('[data-resume-save-state]');
    await expect(status).toContainText('导出暂不可用');
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      status.getByRole('button', { name: '重试' }).click(),
    ]);
    expect(file.suggestedFilename()).toMatch(/\.html$/u);
    await expect(status).toHaveText('HTML 已导出');
  });

  test('keeps project paragraphs and bullets in one editor and supports multiline columns', async ({
    page,
  }, testInfo) => {
    await page.goto(`/profile?profile=${profileId}`);
    await restoreStudioTargetRoles(page);
    const entry = page.locator('[data-resume-template-entry]');
    await entry.getByRole('combobox', { name: '简历模板' }).click();
    await page.getByRole('option', { name: '标准单页' }).click();
    await entry.getByRole('button', { name: '导出', exact: true }).click();
    await page.waitForURL(/\/resume-studio\//u);
    const canvas = page.locator('iframe').contentFrame();
    const saveStatus = page.locator('[data-resume-save-state]');
    // 重复运行时服务会恢复同一模板草稿，已有的章节直接追加一项。
    const addProjects = page.getByRole('button', { name: '新增项目经历', exact: true });
    if (await addProjects.isEnabled()) await addProjects.click();
    await page.getByRole('button', { name: '项目经历', exact: true }).click();
    await page.getByRole('button', { name: '添加一项' }).click();
    const descriptionBlock = canvas
      .locator('[data-section-id="projects"] [data-block-id$=".description"]')
      .last();
    const description = descriptionBlock.locator('[data-description]');
    await expect(descriptionBlock.locator('.row-actions')).toHaveCSS('opacity', '0');
    await descriptionBlock.hover();
    await expect(descriptionBlock.locator('.row-actions')).toHaveCSS('opacity', '1');
    await expect(descriptionBlock.locator('.row-actions')).toHaveCSS('position', 'absolute');
    await description.fill('项目介绍');
    await placeCaretAtStart(description.locator('li').first());
    await page.keyboard.press('Backspace');
    await expect(description.locator('li')).toHaveCount(0);
    await expect(description).toHaveText('项目介绍');
    await description.press('End');
    await description.press('Enter');
    await description.pressSequentially('第一条职责');
    await description.press('ControlOrMeta+Shift+8');
    await description.press('Enter');
    await description.pressSequentially('第二条职责');
    await expect(description.locator('li')).toHaveCount(2);
    await placeCaretAtStart(description.locator('li').last());
    await page.keyboard.press('Backspace');
    await expect(description.locator('li')).toHaveCount(1);
    const addCertificate = page.getByRole('button', { name: '新增证书', exact: true });
    if (await addCertificate.isEnabled()) await addCertificate.click();
    await page.getByRole('button', { name: '证书', exact: true }).click();
    await expect(saveStatus).toContainText('已保存');
    await canvas.locator('[data-section-id="certificates"] .resume-block').last().hover();
    await canvas
      .locator('[data-section-id="certificates"]')
      .getByRole('button', { name: '在本块后新增 1 栏', exact: true })
      .last()
      .click();
    const block = canvas.locator('[data-section-id="certificates"] [data-description]').last();
    // 预览可能包含上次运行保存的段落，只校验本轮新增内容。
    const secondParagraph = `完整章节第二段（第${String(testInfo.repeatEachIndex + 1)}轮）`;
    await block.fill('完整章节第一段');
    await block.press('End');
    await block.press('Enter');
    await block.pressSequentially(secondParagraph);
    await page.getByRole('button', { name: '预览', exact: true }).click();
    const preview = page
      .getByRole('dialog', { name: /导出效果预览/u })
      .locator('iframe')
      .contentFrame();
    await expect(preview.getByText(secondParagraph)).toBeVisible();
    await page.getByRole('button', { name: '关闭预览' }).click();
    await expect(saveStatus).toContainText('已保存');
    await page.reload();
    await expect(description).toContainText('项目介绍');
    await expect(description.locator('li')).toHaveCount(1);
    await expect(block).toContainText(secondParagraph);
    // 1、浮动操作针对文本块，删除描述不能误删项目标题。
    const headers = canvas.locator('[data-section-id="projects"] [data-block-id$=".header"]');
    const headerCount = await headers.count();
    await descriptionBlock.hover();
    await descriptionBlock.getByRole('button', { name: '在本块后新增 2 栏', exact: true }).click();
    const inserted = canvas.locator('[data-section-id="projects"] .text-row').last();
    await expect(inserted.locator('.text-cell')).toHaveCount(2);
    await inserted.hover();
    await inserted.getByRole('button', { name: '删除本块', exact: true }).click();
    await descriptionBlock.hover();
    await descriptionBlock.getByRole('button', { name: '删除本块', exact: true }).click();
    await expect(headers).toHaveCount(headerCount);
  });

  test('restores a template draft, autosaves edits and exports self-contained HTML', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/profile?profile=${profileId}`);
    await restoreStudioTargetRoles(page);

    const entry = page.locator('[data-resume-template-entry]');
    await entry.getByRole('combobox', { name: '简历模板' }).click();
    await page.getByRole('option', { name: '简洁单页' }).click();
    await Promise.all([
      page.waitForURL(/\/resume-studio\//u, { timeout: 30_000, waitUntil: 'commit' }),
      entry.getByRole('button', { name: '导出', exact: true }).click(),
    ]);
    await expect(page.locator('[data-resume-studio]')).toBeVisible();
    await expect(page.getByText('简洁单页', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '放大编辑' })).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: '简历章节' })).toBeVisible();
    const saveStatus = page.locator('[data-resume-save-state]');
    const backButton = page.getByRole('button', { name: /返回个人资料/u });
    const backColor = await backButton.evaluate((element) => getComputedStyle(element).color);
    await backButton.hover();
    await expect(backButton).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect
      .poll(() => backButton.evaluate((element) => getComputedStyle(element).color))
      .not.toBe(backColor);
    const controlsBox = await page.locator('[data-format-controls]').boundingBox();
    const canvasBox = await page
      .getByRole('region', { name: '可直接编辑的简历画布' })
      .boundingBox();
    expect(controlsBox).not.toBeNull();
    expect(canvasBox).not.toBeNull();
    expect(
      Math.abs(
        (controlsBox?.x ?? 0) +
          (controlsBox?.width ?? 0) / 2 -
          ((canvasBox?.x ?? 0) + (canvasBox?.width ?? 0) / 2),
      ),
    ).toBeLessThan(2);

    const canvas = page.locator('iframe').contentFrame();
    const name = canvas.locator('[data-field="basicInfo.name"]');
    await expect(name).toHaveAttribute('contenteditable', 'true');
    await name.fill('浏览器测试候选人');
    await page.getByRole('button', { name: '增大字号' }).click();
    await expect(saveStatus).toContainText('已保存');
    await expect(canvas.locator('[data-field="basicInfo.name"]')).toHaveText('浏览器测试候选人');
    await expect(canvas.locator('[data-section-id="basic"]')).toHaveAttribute(
      'style',
      /--section-font-size:13px/u,
    );
    await expect(canvas.getByText('研发 / 大模型应用实习生 / Agent 实习生')).toBeVisible();
    const nameBox = await canvas.locator('h1').boundingBox();
    const directionBox = await canvas.locator('.role-line').boundingBox();
    expect(nameBox).not.toBeNull();
    expect(directionBox).not.toBeNull();
    expect(directionBox?.x ?? 0).toBeGreaterThan((nameBox?.x ?? 0) + (nameBox?.width ?? 0));
    await expect(canvas.locator('body')).toHaveClass('template-one-page');
    await expect(canvas.locator('.section-icon svg').first()).toBeVisible();
    await expect(canvas.locator('[data-section-id="education"] .section-body')).toBeVisible();
    await expect(canvas.locator('[data-section-id="skills"] li')).toHaveCount(2);
    await expect(canvas.locator('[data-section-id="target"]')).toHaveCount(0);
    await expect(canvas.locator('[data-section-id="languages"]')).toHaveCount(0);

    const previewButton = page.getByRole('button', { name: '预览', exact: true });
    await previewButton.click();
    const previewDialog = page.getByRole('dialog', { name: /导出效果预览/u });
    await expect(previewDialog).toBeVisible();
    const previewCanvas = previewDialog.locator('iframe').contentFrame();
    await expect(previewCanvas.locator('body')).toHaveClass('template-one-page');
    await expect(previewCanvas.locator('[contenteditable]')).toHaveCount(0);
    await expect(previewCanvas.locator('.is-active')).toHaveCount(0);
    await expect(previewCanvas.locator('[data-section-id="languages"]')).toHaveCount(0);
    await previewDialog.getByRole('button', { name: '返回编辑' }).click();
    await expect(previewDialog).toBeHidden();
    await expect(previewButton).toBeFocused();

    await page.getByRole('button', { name: '新增工作经历', exact: true }).click();
    await page.getByRole('button', { name: '工作经历', exact: true }).click();
    await page.getByRole('button', { name: '添加一项' }).click();
    const organization = canvas.locator('[data-field$=".organization"]').last();
    await expect(organization).toBeVisible();
    await organization.fill('浏览器测试公司');
    await page.getByRole('button', { name: '增大字距' }).click();
    await expect(saveStatus).toContainText('已保存');
    await expect(canvas.getByText('浏览器测试公司')).toBeVisible();
    expect((await new AxeBuilder({ page }).exclude('iframe').analyze()).violations).toEqual([]);

    const exported = page.waitForEvent('download');
    await page.getByRole('button', { name: '导出 HTML' }).click();
    const file = await exported;
    expect(file.suggestedFilename()).toMatch(/简洁单页-\d{8}\.html$/u);
    await expect(saveStatus).toContainText('HTML 已导出');

    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
    await expect(page.getByRole('navigation', { name: '简历章节' })).toBeVisible();
    await page.getByRole('button', { name: '基本信息', exact: true }).click();
    await expect(page.getByRole('region', { name: '简历排版工具' })).toBeVisible();
    await expect(canvas.locator('[data-field="basicInfo.name"]')).toHaveAttribute(
      'contenteditable',
      'true',
    );
  });

  test('窄屏和横屏预览按可用宽度显示整张纸，排版按钮互不遮挡', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(`/profile?profile=${profileId}`);
    await page.getByRole('button', { name: '导出', exact: true }).click();
    await page.waitForURL(/\/resume-studio\//u);
    const preview = page.getByRole('button', { name: '预览', exact: true });
    const dialog = page.getByRole('dialog', { name: /导出效果预览/u });
    for (const [width, height] of [
      [320, 568],
      [375, 740],
      [568, 320],
      [915, 655],
    ] as const) {
      await page.setViewportSize({ width, height });
      await preview.click();
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('iframe')).toBeVisible();
      // 1、只有纸张容器允许纵向滚动，标题、底部按钮不受裁切。
      const viewport = dialog.locator('iframe').locator('../..');
      expect(await viewport.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      expect(await dialog.evaluate((node) => node.scrollHeight <= node.clientHeight)).toBe(true);
      await dialog.getByRole('button', { name: '返回编辑' }).click();
      await expect(preview).toBeFocused();
    }

    // 2、可添加条目的章节需要同时容纳恢复默认和新增操作。
    await page.getByRole('button', { name: '教育经历', exact: true }).click();
    const reset = page.getByRole('button', { name: '恢复默认' });
    const add = page.getByRole('button', { name: '添加一项' });
    await expect(add).toBeVisible();
    expect(await reset.evaluate((node) => node.getBoundingClientRect().right)).toBeLessThan(
      await add.evaluate((node) => node.getBoundingClientRect().left),
    );
    await page.setViewportSize({ width: 568, height: 320 });
    await page.getByRole('region', { name: '简历排版工具' }).evaluate((node) => {
      node.scrollIntoView({ block: 'start' });
    });
    await page.getByRole('button', { name: '增大字号' }).click({ trial: true });
  });

  test('手机放大画布可双向滚动编辑，预览独立缩放并可还原返回', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(`/profile?profile=${profileId}`);
    await page.getByRole('button', { name: '导出', exact: true }).click();
    await page.waitForURL(/\/resume-studio\//u);
    const editor = page.getByRole('region', { name: '可直接编辑的简历画布' }).locator('iframe');
    const paper = editor.contentFrame().locator('html');
    const endDate = editor.contentFrame().locator('[data-field="education.0.endDate"]');
    const zoom = page.getByRole('button', { name: '放大编辑' });
    const fit = page.getByRole('button', { name: '适应宽度' });

    // 1、滚动到 A4 纸张的右下角，窗口本身没有被纸张撑宽。
    await expect(endDate).toBeVisible();
    await zoom.click();
    await expect(fit).toBeInViewport();
    await editor.hover();
    await page.mouse.wheel(1100, 1300);
    await expect
      .poll(() => paper.evaluate((node) => node.scrollLeft > 0 && node.scrollTop > 0))
      .toBe(true);
    await expect(fit).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );

    // 2、修改纸张右侧日期，适应宽度后恢复原浏览位置，保留内容和自动保存。
    await endDate.fill('2026-06');
    await fit.click();
    await expect(page.getByRole('button', { name: /返回个人资料/u })).toBeInViewport();
    await expect(endDate).toHaveText('2026-06');
    await expect(page.locator('[data-resume-save-state]')).toHaveText('已保存');
    expect(await paper.evaluate((node) => node.scrollLeft)).toBe(0);

    // 3、放大编辑时，预览仍显示完整纸宽；关闭预览不改变画布模式。
    await page.setViewportSize({ width: 375, height: 740 });
    await zoom.click();
    await page.getByRole('button', { name: '预览', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: /导出效果预览/u });
    const preview = dialog.locator('iframe');
    await expect(preview.contentFrame().locator('body')).toContainText('2026-06');
    expect(await preview.evaluate((node) => node.getBoundingClientRect().width)).toBeLessThan(375);
    await dialog.getByRole('button', { name: '返回编辑' }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '导出 HTML' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.html$/u);
    await fit.click();
    await page.getByRole('button', { name: /返回个人资料/u }).click();
    await expect(page).toHaveURL(`/profile?profile=${profileId}#resume-basic`);
  });

  test('重新生成等待画布失焦保存，失败时窗口内提示并保留编辑入口', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 600 });
    await page.goto(`/profile?profile=${profileId}`);
    await page.getByRole('button', { name: '导出', exact: true }).click();
    await page.waitForURL(/\/resume-studio\//u);
    await restoreStudioTargetRoles(page);
    await page.reload();
    // 1、延迟画布失焦保存，确保重新生成请求使用的是保存后的版本。
    const pending = Promise.withResolvers<undefined>();
    const revision = 100;
    await page.route('**/api/resume-drafts/*', async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue();
      await pending.promise;
      await route.fulfill({ json: { data: { draft: { revision } } } });
    });
    await page.route('**/api/resume-drafts/*/refresh', async (route) => {
      expect(route.request().postDataJSON()).toEqual({ expectedRevision: revision });
      await route.fulfill({ status: 503, json: { error: { message: '更新暂不可用' } } });
    });
    const opener = page.getByRole('button', { name: '使用最新在线简历' });
    const dialog = page.getByRole('alertdialog');
    const name = page.locator('iframe').contentFrame().locator('[data-field="basicInfo.name"]');
    try {
      await name.fill('待保存候选人');
      await opener.click();
      await expect(page.locator('html')).toHaveCSS('overflow', 'hidden');
      await dialog.getByRole('button', { name: '重新生成' }).click();
    } finally {
      pending.resolve(undefined);
    }
    // 2、错误必须留在可见窗口内，退出后仍可继续编辑当前草稿。
    await expect(dialog.getByRole('alert')).toHaveText('更新暂不可用');
    await page.keyboard.press('Escape');
    await expect(opener).toBeFocused();
    await expect(name).toHaveText('待保存候选人');
  });
});
