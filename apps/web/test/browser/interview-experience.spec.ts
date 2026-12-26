import { expect, test } from '@playwright/test';

test.describe('个人面经导入', () => {
  test('校对保留逐字输入、阻止误离开并在删除弹窗内反馈失败', async ({ page }) => {
    await page.goto('/interview/experiences');
    const online = page.getByRole('form', { name: '在线填写' });
    await online.getByRole('button', { name: '生成校对草稿' }).click();
    await expect(online.getByRole('alert')).toBeFocused();
    await online.getByLabel('问题', { exact: true }).fill('如何设计限流？');
    await online.getByRole('button', { name: '生成校对草稿' }).click();

    const review = page.getByRole('form', { name: '校对后再入库' });
    const role = review.getByRole('textbox', { name: '岗位', exact: true });
    const tags = review.getByRole('textbox', { name: '标签', exact: true });
    const notes = review.getByRole('textbox', { name: '过程与备注', exact: true });
    await role.pressSequentially('AI Engineer');
    await tags.pressSequentially('API, SQL、Cache');
    await notes.pressSequentially('line 1');
    await notes.press('Enter');
    await notes.pressSequentially('line 2');
    const confirmations: string[] = [];
    page.once('dialog', async (dialog) => {
      confirmations.push(dialog.message());
      await dialog.dismiss();
    });
    await page.getByRole('link', { name: '返回历史面经' }).click();
    expect(confirmations).toHaveLength(1);
    await expect(tags).toHaveValue('API, SQL、Cache');
    await review.getByRole('button', { name: '保存草稿' }).click();
    await expect(tags).toHaveValue('API、SQL、Cache');
    await page.reload();
    await expect(role).toHaveValue('AI Engineer');
    await expect(notes).toHaveValue('line 1\nline 2');
    await expect(tags).toHaveValue('API、SQL、Cache');

    const preview = page.getByRole('button', { name: '查看删除影响' });
    await preview.click();
    const dialog = page.getByRole('dialog', { name: /删除/ });
    await expect(dialog).toBeVisible();
    await expect(page.locator('html')).toHaveCSS('overflow', 'hidden');
    await page.route('**/api/interview/experiences/*/deletion', (route) =>
      route.fulfill({ status: 409, json: { error: { message: '请重新预览' } } }),
    );
    await dialog.getByRole('textbox').fill('DELETE');
    await dialog.getByRole('button', { name: '永久删除' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('请重新预览');
    await page.keyboard.press('Escape');
    await expect(preview).toBeFocused();
    await expect(page.locator('html')).not.toHaveCSS('overflow', 'hidden');
  });

  test('shows the standard template and accepts an online entry as history', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 950 });
    await page.goto('/interview/experiences');

    await expect(page.getByRole('heading', { name: '历史面经', level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: '历史面经' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const download = page.getByRole('link', { name: '下载', exact: true });
    await expect(download).toHaveAttribute('href', '/api/interview/experiences/template');
    await expect(download.locator('svg')).toBeVisible();

    const previewTrigger = page.getByRole('button', { name: '预览', exact: true });
    await previewTrigger.click();
    const templateDialog = page.getByRole('dialog', { name: '个人面经 Markdown 模板' });
    await expect(templateDialog).toBeVisible();
    await expect(templateDialog.getByLabel('个人面经模板内容')).toContainText(
      '模板版本：personal-experience@v1',
    );
    await templateDialog.getByRole('button', { name: '关闭' }).click();
    await expect(templateDialog).toBeHidden();
    await expect(previewTrigger).toBeFocused();

    await previewTrigger.click();
    await page.keyboard.press('Escape');
    await expect(templateDialog).toBeHidden();
    await expect(previewTrigger).toBeFocused();

    await previewTrigger.click();
    await page.mouse.click(4, 4);
    await expect(templateDialog).toBeHidden();
    await expect(previewTrigger).toBeFocused();

    const online = page.getByRole('form', { name: '在线填写' });
    await online.getByLabel('公司', { exact: true }).fill('浏览器测试公司');
    await online.getByLabel('岗位', { exact: true }).fill('平台工程师');
    await online.getByLabel('面试阶段', { exact: true }).fill('技术一面');
    await online.getByRole('button', { name: '选择面试日期' }).click();
    const calendar = page.getByRole('dialog', { name: '面试日期日历' });
    await expect(calendar).toBeVisible();
    await expect
      .poll(async () => {
        const field = await online.getByLabel('面试日期', { exact: true }).boundingBox();
        const popup = await calendar.boundingBox();
        return Math.abs((field?.width ?? 0) - (popup?.width ?? 1));
      })
      .toBeLessThan(1);
    await calendar.getByRole('button', { name: '今天' }).click();
    await expect(online.getByLabel('面试日期', { exact: true })).not.toHaveValue('');
    await online.getByLabel('标签', { exact: true }).fill('TypeScript、数据库');
    await online.getByLabel('问题', { exact: true }).fill('如何保证任务重复执行时的数据一致性？');
    await online.getByLabel('当时的回答（可留空）').fill('使用内容哈希和事务内唯一约束。');
    await online.getByLabel('复盘（可选）').fill('补充并发冲突的处理过程。');
    await online.getByRole('button', { name: '生成校对草稿' }).click();

    await expect(page).toHaveURL(/\/interview\/experiences\/[0-9a-f-]+$/);
    await expect(page.getByRole('heading', { name: '校对后再入库' })).toBeVisible();
    await expect(page.getByRole('form', { name: '校对后再入库' })).toBeVisible();
    const answer = page.getByLabel('当时的回答（可留空）');
    await answer.fill('使用内容哈希、短事务和数据库唯一约束。');
    const saved = page.waitForResponse(
      (response) => response.url().endsWith('/draft') && response.request().method() === 'PUT',
    );
    await page.getByRole('button', { name: '保存草稿' }).click();
    expect((await saved).status()).toBe(200);
    await expect(
      page.getByLabel('通知').getByRole('status').filter({ hasText: '草稿已保存' }),
    ).toBeVisible();
    await page.getByRole('button', { name: '接受为历史面经' }).click();

    await expect(page.getByRole('heading', { name: '已进入历史面经' })).toBeVisible();
    await expect(page.getByText('使用内容哈希、短事务和数据库唯一约束。')).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      )
      .toBe(true);

    // 重新进入列表使详情等待可观察，记录行保持自己的展示样式。
    await page.goto('/interview/experiences');
    const record = page
      .getByRole('region', { name: '草稿与历史记录' })
      .getByRole('link', { name: /浏览器测试公司 · 平台工程师/ });
    const href = await record.getAttribute('href');
    if (!href) throw new Error('面经记录缺少详情链接');
    const release = Promise.withResolvers<undefined>();
    await page.route(
      (url) => url.pathname === href,
      async (route) => {
        if (route.request().headers().rsc === '1') await release.promise;
        await route.continue();
      },
    );
    try {
      await record.click();
      await expect(record.locator('[data-navigation-pending]')).toBeAttached();
      await expect(record).toHaveCSS('box-shadow', 'none');
      await expect(record).toHaveCSS('text-decoration-line', 'none');
    } finally {
      release.resolve(undefined);
    }
    await expect(page).toHaveURL(new RegExp(`${href}$`));
  });
});
