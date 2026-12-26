import { expect, test } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';

for (const width of [1280, 768, 390]) {
  test(`job row navigation preserves actions and list context at ${String(width)}px`, async ({
    page,
    context,
  }) => {
    const tooltipErrors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' && message.text().includes('as a container to `createRoot`')) {
        tooltipErrors.push(message.text());
      }
    });
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await context.route('https://careers.tencent.com/**', async (route) => {
      await route.fulfill({ body: 'Fixture official page' });
    });
    const listPath = '/jobs?q=大模型&category=internship&sort=updated_desc&page=1';
    await page.goto(listPath);
    const listUrl = page.url();
    const record = page
      .getByRole('row')
      .filter({ has: page.getByRole('link', { name: '大模型应用实习生', exact: true }) });
    await expect(record).toBeVisible();
    // 1、勾选、评分弹层及官网链接都不能触发父行导航。
    if (width === 1280) {
      const all = page.getByRole('checkbox', { name: '选择当前页全部职位' });
      const rows = page.locator('tbody input[type="checkbox"]');
      await all.check();
      await expect(page.locator('tbody input:checked')).toHaveCount(await rows.count());
      await all.uncheck();
      await expect(page.locator('tbody input:checked')).toHaveCount(0);
      // 标题链接本身既是唯一的键盘焦点，也负责显示全文提示。
      const title = record.getByRole('link', { name: '大模型应用实习生', exact: true });
      await record.getByRole('checkbox').press('Tab');
      await expect(title).toBeFocused();
      await expect(title.getByRole('tooltip')).toHaveText('大模型应用实习生');
      await page.keyboard.press('Escape');
      await expect(title.getByRole('tooltip')).toHaveCount(0);
      // 从链接文字内部开始拖选，浏览器不能把手势当成拖动链接。
      const bounds = await title.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const { left, right, top, height } = range.getBoundingClientRect();
        return { left, right, y: top + height / 2 };
      });
      await page.mouse.move(bounds.right - 2, bounds.y);
      await page.mouse.down();
      await page.mouse.move(bounds.left - 1, bounds.y, { steps: 8 });
      await page.mouse.up();
      await expect
        .poll(() => page.evaluate(() => window.getSelection()?.toString().trim()))
        .toBe('大模型应用实习生');
      expect(page.url()).toBe(listUrl);
      await page.evaluate(() => window.getSelection()?.removeAllRanges());
    }
    await record.getByRole('checkbox').check();
    await expect(record.getByRole('checkbox')).toBeChecked();
    expect(page.url()).toBe(listUrl);
    const scoreButton = record.getByRole('button', { name: '评分', exact: true });
    await scoreButton.scrollIntoViewIfNeeded();
    // 滚动关闭弹层是现有契约，先等布局帧完成再打开，避免测试自身滚动立即关闭弹层。
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              resolve();
            });
          }),
        ),
    );
    await scoreButton.click();
    await expect(page.getByRole('button', { name: /LLM 深度评分/ })).toBeVisible();
    expect(page.url()).toBe(listUrl);
    await page.keyboard.press('Escape');
    await page.route('**/api/jobs/*/match', async (route) => {
      await route.fulfill({ status: 503, json: { error: { message: '测试评分暂不可用' } } });
    });
    await record.getByRole('button', { name: '评分', exact: true }).click();
    // 弹层沿用滚动关闭契约，原生激活避免测试框架为点击目标滚动页面。
    await page
      .getByRole('button', { name: /LLM 深度评分/ })
      .evaluate((button: HTMLButtonElement) => {
        button.click();
      });
    await expect(page.getByText('测试评分暂不可用', { exact: true })).toBeVisible();
    expect(page.url()).toBe(listUrl);
    for (const name of ['大模型应用实习生', '投递']) {
      const popupPromise = page.waitForEvent('popup');
      await record.getByRole('link', { name, exact: true }).click();
      const popup = await popupPromise;
      expect(page.url()).toBe(listUrl);
      await popup.close();
    }
    // 2、文本选择和修饰键不会误跳，空白区域的正常点击才激活真实链接。
    const body = record.getByRole('cell').nth(5);
    await body.click({ modifiers: ['Control'] });
    expect(page.url()).toBe(listUrl);
    await body.evaluate((element) => {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(element);
      selection?.removeAllRanges();
      selection?.addRange(range);
      element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(page.url()).toBe(listUrl);
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    const detailLink = record.getByRole('link', { name: '查看职位详情：大模型应用实习生' });
    const href = await detailLink.getAttribute('href');
    if (!href) throw new Error('Expected internal detail link.');
    expect(new URL(href, listUrl).searchParams.get('profile')).toBeTruthy();
    await page.screenshot({
      path: `../../var/job-row-navigation-${String(width)}.png`,
      fullPage: true,
    });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await (width > 900 ? body : record).click({ position: { x: 4, y: 4 } });
    await expect(page).toHaveURL(new URL(href, listUrl).href, { timeout: 45_000 });
    await expect(page.getByRole('heading', { name: '匹配与建议' })).toBeVisible();
    const detailHeader = page.locator('main header').filter({
      has: page.getByRole('heading', { name: '大模型应用实习生', exact: true }),
    });
    await expect(detailHeader.locator('[data-company-logo]')).toBeVisible();
    await expect(page.getByRole('heading', { name: '修订时间线' })).toHaveCount(0);
    await page.getByRole('link', { name: '← 返回职位列表' }).click();
    await expect(page).toHaveURL(listUrl);
    // 3、原生详情链接支持键盘 Enter，与行点击去往同一站内页面。
    await detailLink.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new URL(href, listUrl).href);
    expect(tooltipErrors).toEqual([]);
  });
}

test('键盘打开职位评分后可依次访问两种方式，退出时接回原行的焦点顺序', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/jobs?category=internship');
  const rows = page.getByRole('table', { name: '可投递职位列表' }).locator('tbody tr');
  const trigger = rows.first().getByRole('button', { name: '评分', exact: true });
  const panel = page.getByRole('dialog', { name: '选择评分方式' });
  const rules = panel.getByRole('button', { name: /^规则评分/ });
  const llm = panel.getByRole('button', { name: /^LLM 深度评分/ });

  await trigger.press('Enter');
  await expect(rules).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(llm).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(panel).toBeHidden();

  await page.keyboard.press('Space');
  await expect(rules).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(trigger).toBeFocused();
  await expect(panel).toBeHidden();

  await page.keyboard.press('Enter');
  await expect(rules).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(panel).toBeHidden();
  await expect(rows.nth(1).getByRole('checkbox')).toBeFocused();
});

test('job filters and detail round trip retain the same document and browser history', async ({
  page,
}) => {
  await page.goto('/jobs?q=大模型&page=1');
  const originalUrl = page.url();
  const documentTimeOrigin = await page.evaluate(() => performance.timeOrigin);
  const form = page.getByRole('form', { name: '职位筛选' });
  const keyword = form.getByRole('textbox', { name: '关键词' });
  await keyword.fill('AI 产品');
  await keyword.evaluate((node) => {
    node.setAttribute('data-before-search', 'true');
  });
  await form.getByRole('button', { name: '搜索' }).click();
  const detail = page.getByRole('link', { name: '查看职位详情：AI 产品实习生' });
  await expect(detail).toBeVisible({ timeout: 45_000 });
  const filteredUrl = page.url();
  expect(new URL(filteredUrl).searchParams.get('q')).toBe('AI 产品');
  await expect(keyword).toHaveAttribute('data-before-search', 'true');
  await page.goBack();
  await expect(keyword).toHaveValue('大模型');
  await page.goForward();
  await expect(keyword).toHaveValue('AI 产品');
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentTimeOrigin);
  await detail.click();
  const back = page.getByRole('link', { name: '← 返回职位列表' });
  await expect(back).toBeVisible({ timeout: 45_000 });
  const detailUrl = page.url();
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentTimeOrigin);
  await back.click();
  await expect(page).toHaveURL(filteredUrl);
  await expect(detail).toBeVisible();
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentTimeOrigin);
  await page.goBack();
  await expect(page).toHaveURL(detailUrl);
  await page.goBack();
  await expect(page).toHaveURL(filteredUrl);
  await page.goBack();
  await expect(page).toHaveURL(originalUrl);
  await expect(form.getByRole('textbox', { name: '关键词' })).toHaveValue('大模型');
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentTimeOrigin);
});

test('rejects external job detail return targets', async ({ page }) => {
  await page.goto('/jobs');
  const href = await page.locator('a[data-row-detail-link]').first().getAttribute('href');
  if (!href) throw new Error('Expected detail link.');
  const url = new URL(href, page.url());
  url.searchParams.set('returnTo', 'https://example.com/unsafe');
  await page.goto(url.href);
  await expect(page.getByRole('link', { name: '← 返回职位列表' })).toHaveAttribute(
    'href',
    /^\/jobs(?:\?|$)/,
  );
});
