import { expect, test } from '@playwright/test';

test.describe('校招实习管理台核心流程', () => {
  test('keeps the document when navigating from jobs to tasks and usage', async ({ page }) => {
    // 独立开发服务器首次访问职位和任务时会分别编译路由。
    test.setTimeout(90_000);
    await page.goto('/jobs');
    const documentTimeOrigin = await page.evaluate(() => performance.timeOrigin);
    const nav = page.getByRole('navigation', { name: '主导航' });
    const tasks = nav.getByRole('link', { name: '任务', exact: true });
    if (!(await tasks.first().isVisible())) await nav.getByText('更多', { exact: true }).click();
    await tasks.click();
    await expect(page).toHaveURL(/\/tasks$/, { timeout: 45_000 });
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentTimeOrigin);
    const tabs = page.getByRole('navigation', { name: '任务视图' });
    await expect(tabs.getByRole('link', { name: '任务与Agent' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await tabs.getByRole('link', { name: '用量统计' }).click();
    await expect(page).toHaveURL(/\/tasks\?tab=usage$/);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentTimeOrigin);
    await expect(tabs.getByRole('link', { name: '用量统计' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await page.goBack();
    await expect(page).toHaveURL(/\/tasks$/);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentTimeOrigin);
    // 窄屏底栏的工作台链接可直接点击，包括开发模式。
    await page.setViewportSize({ width: 449, height: 742 });
    await nav.getByRole('link', { name: '工作台', exact: true }).click();
    await expect(page.getByRole('heading', { name: '工作台概览' })).toBeVisible();
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentTimeOrigin);
  });

  test('shows the three focused workflow setting groups', async ({ page }) => {
    await page.goto('/settings');
    // 1、移除说明后，渠道选项只占单行高度，单选框与名称居中对齐。
    const channels = page.getByRole('group', { name: '同步招聘渠道' });
    for (const radio of await channels.getByRole('radio').all()) {
      const option = radio.locator('..');
      await expect(option).toHaveCSS('align-items', 'center');
      const bounds = await option.boundingBox();
      expect(bounds?.height).toBeGreaterThanOrEqual(44);
      expect(bounds?.height).toBeLessThanOrEqual(64);
    }
    await expect(page.getByRole('group', { name: '自动同步' })).toBeVisible();
    await expect(page.getByRole('group', { name: '自动匹配' })).toBeVisible();
    await expect(page.getByRole('group', { name: '默认职位视图' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: '同步频率' })).toBeVisible();
    await expect(page.getByRole('group', { name: '执行时间', exact: true })).toBeVisible();
    await expect(page.getByRole('combobox', { name: '默认职位排序' })).toBeVisible();
    await expect(page.getByText('记住筛选条件', { exact: true })).toBeVisible();
    await expect(page.getByLabel('QQ 邮箱授权码')).toBeHidden();
    await page.getByRole('button', { name: '添加邮箱连接' }).click();
    const providers = page.getByRole('menu', { name: '选择邮箱类型' });
    await expect(providers.getByRole('menuitem', { name: /Gmail/ })).toBeVisible();
    await expect(providers.getByRole('menuitem', { name: /Microsoft 365/ })).toBeVisible();
    await expect(providers.getByRole('menuitem', { name: /IMAP 邮箱/ })).toBeVisible();
    await providers.getByRole('menuitem', { name: /Gmail/ }).click();
    await expect(providers).toBeHidden();
    const setup = page.getByRole('alertdialog', { name: '配置 Gmail' });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await setup.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await expect(
      setup.locator('a[href="https://console.cloud.google.com/auth/overview/personal"]'),
    ).toBeVisible();
    await expect(setup).toContainText(
      new URL('/api/mailboxes/oauth/gmail/callback', page.url()).href,
    );
    // 服务账号不是 Web 客户端。拒绝后保留引导，允许用户取消并选择其他邮箱。
    await setup.getByLabel('Google 客户端 JSON').setInputFiles({
      name: 'client_secret_synthetic_1234567890abcdefghijklmnopqrstuvwxyz.apps.googleusercontent.com.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{"type":"service_account"}'),
    });
    expect(await setup.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    const rejected = page.waitForResponse('**/api/mailboxes/oauth/gmail/start');
    await setup.getByRole('button', { name: '导入并授权' }).click();
    expect((await rejected).status()).toBe(400);
    await expect(setup.getByRole('alert')).toBeVisible();
    await setup.getByRole('button', { name: '取消' }).click();
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByRole('button', { name: '添加邮箱连接' }).click();
    await page
      .getByRole('menu', { name: '选择邮箱类型' })
      .getByRole('menuitem', { name: /IMAP 邮箱/ })
      .click();
    const mailboxType = page.getByRole('combobox', { name: '邮箱类型', exact: true });
    await expect(mailboxType).toHaveAttribute('data-authored-select-trigger', 'true');
    await expect(mailboxType).toContainText('QQ 邮箱');
    await mailboxType.click();
    await page.getByRole('option', { name: '其他 IMAP 邮箱', exact: true }).click();
    await expect(page.getByLabel('IMAP 主机', { exact: true })).toBeVisible();
    await expect(page.getByLabel('应用专用密码', { exact: true })).toBeVisible();
    await mailboxType.click();
    await page.getByRole('option', { name: 'QQ 邮箱', exact: true }).click();
    await expect(page.getByLabel('IMAP 主机', { exact: true })).toBeHidden();
    const credential = page.getByLabel('QQ 邮箱授权码');
    await credential.fill('fixture-authorization-code');
    await expect(credential).toHaveAttribute('type', 'password');
    const showCredential = page.getByRole('button', { name: '显示授权码' });
    await showCredential.hover();
    await expect
      .poll(() => showCredential.evaluate((element) => getComputedStyle(element).backgroundColor))
      .toBe('rgba(0, 0, 0, 0)');
    await showCredential.click();
    await expect(credential).toHaveAttribute('type', 'text');
    await expect(credential).toHaveValue('fixture-authorization-code');
    await page.getByRole('button', { name: '隐藏授权码' }).click();
    await expect(credential).toHaveAttribute('type', 'password');
    const mailbox = page.getByRole('article').filter({ hasText: 'f***@qq.com' });
    await expect(mailbox.getByText('授权码：已保存')).toBeVisible();
    const savedCredential = mailbox.getByLabel('已保存授权码 f***@qq.com');
    await expect(savedCredential).toHaveAttribute('type', 'password');
    await expect(savedCredential).toHaveValue('••••••••');
    // 等待真实接口完成（含开发路由首次编译），再验证 UI 更新，不提前中断请求。
    const revealed = page.waitForResponse((response) =>
      response.url().endsWith('/api/mailboxes/browser-fixture-qq/credential'),
    );
    await mailbox.getByRole('button', { name: '显示已保存授权码' }).click();
    expect((await revealed).status()).toBe(200);
    await expect(savedCredential).toHaveAttribute('type', 'text');
    await expect(savedCredential).toHaveValue('fixture-authorization-code');
    await mailbox.getByRole('button', { name: '隐藏已保存授权码' }).click();
    await expect(savedCredential).toHaveAttribute('type', 'password');
    await expect(mailbox.getByRole('button', { name: '暂停邮箱同步 f***@qq.com' })).toBeVisible();
    await expect(mailbox.getByRole('button', { name: '删除邮箱连接 f***@qq.com' })).toBeVisible();
    await mailbox.getByRole('button', { name: '编辑邮箱连接 f***@qq.com' }).click();
    await expect(mailbox.getByLabel('文件夹（逗号分隔）')).toHaveValue('INBOX');
    await expect(mailbox.getByLabel('初次回溯天数', { exact: true })).toHaveValue('90');
    const replacement = mailbox.getByLabel('新授权码（不修改请留空）');
    await expect(replacement).toHaveValue('');
    await replacement.fill('replacement-code');
    await mailbox.getByRole('button', { name: '显示新授权码' }).click();
    await expect(replacement).toHaveAttribute('type', 'text');
    await mailbox.getByRole('button', { name: '取消' }).click();
    await expect(mailbox.getByRole('button', { name: '编辑邮箱连接 f***@qq.com' })).toBeVisible();
  });

  test('选择 OAuth 邮箱后在新窗口授权，原页保留草稿并接收结果', async ({ page, context }) => {
    await page.goto('/settings#settings-mailbox');
    await page.getByLabel('记住筛选条件').click();
    // Gmail 在隔离目录真实导入，拦截弹窗首个跨域请求，直接模拟授权完成后的同源页面。
    await context.route(/^https:\/\/(accounts\.google\.com|auth\.example\.test)\//, (route) =>
      route.fulfill({ contentType: 'text/html', body: '<title>授权</title>' }),
    );
    await page.route('**/api/mailboxes', (route) => {
      expect(route.request().method()).toBe('GET');
      const mailbox = {
        mailboxKey: 'fixture',
        providerKey: 'gmail',
        maskedAddress: 'g***@gmail.com',
      };
      return route.fulfill({ json: { data: { mailboxes: [mailbox] } } });
    });
    const clientId = '123-demo.apps.googleusercontent.com';
    const gmailUrl = /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/;
    const microsoftUrl = 'https://auth.example.test/microsoft-graph';
    await page.route('**/api/mailboxes/oauth/microsoft-graph/start', (route) => {
      expect(route.request().method()).toBe('POST');
      return route.fulfill({ json: { data: { authorizationUrl: microsoftUrl } } });
    });
    for (const [provider, name, result, expected] of [
      ['gmail', /Gmail/, 'mailboxConnected=gmail', 'g***@gmail.com'],
      [
        'microsoft-graph',
        /Microsoft 365/,
        'mailboxError=authorization_cancelled',
        '邮箱授权已取消。',
      ],
    ] as const) {
      await page.getByRole('button', { name: '添加邮箱连接' }).click();
      const opened = context.waitForEvent('page');
      await page.getByRole('menuitem', { name }).click();
      if (provider === 'gmail') {
        const setup = page.getByRole('alertdialog', { name: '配置 Gmail' });
        const callback = new URL('/api/mailboxes/oauth/gmail/callback', page.url());
        const web = {
          client_id: clientId,
          client_secret: 'fixture-only-client-secret',
          redirect_uris: [callback.href, callback.href.replace('127.0.0.1', 'localhost')],
        };
        await setup.getByLabel('Google 客户端 JSON').setInputFiles({
          name: 'client.json',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify({ web })),
        });
        await setup.getByRole('button', { name: '导入并授权' }).click();
      }
      const popup = await opened;
      await popup.waitForURL(provider === 'gmail' ? gmailUrl : microsoftUrl);
      if (provider === 'gmail') {
        expect(new URL(popup.url()).searchParams.get('client_id')).toBe(clientId);
      }
      expect(await popup.evaluate(() => window.opener === null)).toBe(true);
      const closed = popup.waitForEvent('close');
      await popup.goto('/settings?' + result, { waitUntil: 'commit' });
      await closed;
      await expect(page.getByText(expected, { exact: true })).toBeVisible();
      await expect(page).toHaveURL('/settings#settings-mailbox');
      await expect(page.getByRole('button', { name: '保存设置', exact: true })).toBeEnabled();
    }
    // 上面的模拟回传未向 Google 换取令牌。模拟已保存的客户端，确认页面无需再次传输密钥。
    await page.route('**/api/mailboxes/oauth/gmail/start', (route) =>
      route.fulfill({
        json: {
          data: {
            authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=' + clientId,
          },
        },
      }),
    );
    await page.getByRole('button', { name: '添加邮箱连接' }).click();
    const [request, popup] = await Promise.all([
      page.waitForRequest('**/api/mailboxes/oauth/gmail/start'),
      context.waitForEvent('page'),
      page.getByRole('menuitem', { name: /Gmail/ }).click(),
    ]);
    expect(request.postData()).toBeNull();
    await popup.waitForURL(gmailUrl);
    await popup.close();
  });

  test('keeps the mailbox settings panel within a narrow viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/settings');

    const panel = page.getByRole('region', { name: '邮箱连接' });
    const heading = panel.getByRole('heading', { name: '邮箱连接' });
    const addButton = panel.getByRole('button', { name: '添加邮箱连接' });
    const panelBox = await panel.boundingBox();
    const headingBox = await heading.boundingBox();
    const addButtonBox = await addButton.boundingBox();
    if (!panelBox || !headingBox || !addButtonBox) throw new Error('Mailbox panel did not render.');
    expect(panelBox.x).toBeGreaterThanOrEqual(0);
    expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(390);
    expect(headingBox.x + headingBox.width).toBeLessThanOrEqual(390);
    expect(addButtonBox.x + addButtonBox.width).toBeLessThanOrEqual(390);
    expect(
      panelBox.x + panelBox.width - (addButtonBox.x + addButtonBox.width),
    ).toBeGreaterThanOrEqual(8);

    await addButton.click();
    const menu = panel.getByRole('menu', { name: '选择邮箱类型' });
    const menuBox = await menu.boundingBox();
    if (!menuBox) throw new Error('Mailbox provider menu did not render.');
    expect(menuBox.x).toBeGreaterThanOrEqual(0);
    expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(390);

    const mailbox = panel.getByRole('article').filter({ hasText: 'f***@qq.com' });
    await mailbox.getByRole('button', { name: '编辑邮箱连接 f***@qq.com' }).click();
    await expect(mailbox.getByLabel('文件夹（逗号分隔）')).toBeVisible();
    const foldersBox = await mailbox.getByLabel('文件夹（逗号分隔）').boundingBox();
    const lookbackBox = await mailbox
      .getByLabel('初次回溯天数', { exact: true })
      .last()
      .boundingBox();
    if (!foldersBox || !lookbackBox) throw new Error('Mailbox edit form did not render.');
    expect(foldersBox.x + foldersBox.width).toBeLessThanOrEqual(390);
    expect(lookbackBox.x + lookbackBox.width).toBeLessThanOrEqual(390);
  });

  test('renders the JobHunter mark in navigation and the dashboard hero', async ({ page }) => {
    await page.goto('/');

    const navigationLogo = page.locator('[data-brand-logo="navigation"]');
    const dashboardLogo = page.locator('[data-brand-logo="dashboard"]');
    await expect(navigationLogo).toBeVisible();
    await expect(dashboardLogo).toBeVisible();
    await expect(page.getByRole('link', { name: 'JobHunter' })).toBeVisible();
    await expect(page.locator('link[rel="icon"]').last()).toHaveAttribute(
      'href',
      '/assets/brand/jobhunter-mark-96.png',
    );
    await expect
      .poll(() =>
        navigationLogo.evaluate(
          (image: HTMLImageElement) => image.complete && image.naturalWidth === 96,
        ),
      )
      .toBe(true);
    await expect
      .poll(() =>
        dashboardLogo.evaluate(
          (image: HTMLImageElement) => image.complete && image.naturalWidth > 0,
        ),
      )
      .toBe(true);
  });

  test('creates an interview session with an optional current project and remains usable on mobile', async ({
    page,
  }) => {
    await page.goto('/interview');
    await page.getByRole('button', { name: '新建会话' }).click();
    await page.getByRole('combobox', { name: '关联项目（可选）' }).click();
    await page.getByRole('option').nth(1).click();
    await page.getByRole('textbox', { name: '消息', exact: true }).fill('请开始面试');
    await page.getByRole('button', { name: '发送', exact: true }).click();
    // 输入框也包含相同文本，等消息回读后再检查窄屏布局，避免提前关闭页面中断发送。
    const messages = page.getByRole('list', { name: '对话消息' });
    await expect(messages.getByText('请开始面试', { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
    await expect(page.getByRole('button', { name: '暂停' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '完成会话' })).toHaveCount(0);
  });

  test('filters internship jobs and links titles to official details', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await page.goto('/jobs');

    await expect(page.getByRole('link', { name: '大模型应用实习生', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: '历史算法实习生', exact: true })).toHaveCount(0);
    await page
      .locator('details')
      .filter({ hasText: '筛选职位' })
      .getByText(/^筛选职位/)
      .click();
    await page.getByLabel('关键词').fill('大模型');
    await page.getByRole('button', { name: '搜索', exact: true }).click();
    await expect(page).toHaveURL(/q=%E5%A4%A7%E6%A8%A1%E5%9E%8B/);

    const link = page.getByRole('link', { name: '大模型应用实习生', exact: true }).first();
    await expect(link).toHaveAttribute('href', 'https://careers.tencent.com/campus/agent-intern');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  test('matches the shared job filter arrow and clears companies through the all option', async ({
    page,
  }) => {
    await page.goto('/jobs?company=示例公司');
    const toggle = page.getByRole('combobox', { name: '公司', exact: true });
    const arrow = toggle.locator('svg');
    const sharedArrow = page.getByRole('combobox', { name: '状态', exact: true }).locator('svg');

    // 1、展开箭头与共享单选控件使用同一图形和尺寸。
    await expect(arrow.locator('path')).toHaveAttribute(
      'd',
      (await sharedArrow.locator('path').getAttribute('d')) ?? '',
    );
    await expect(arrow).toHaveCSS('width', '18px');
    await expect(sharedArrow).toHaveCSS('width', '18px');
    await toggle.click();
    const options = page.getByRole('listbox', { name: '公司', exact: true });
    await expect(options).toBeVisible();
    await options.getByRole('option', { name: '全部公司', exact: true }).press('Escape');
    await expect(options).toBeHidden();

    // 2、清空使用同一列表的全部选项，不保留隐藏公司条件。
    await toggle.click();
    await options.getByRole('option', { name: '全部公司', exact: true }).click();
    await expect(toggle).toContainText('全部公司');
    await expect(page.locator('input[name="company"]')).toHaveValue('');
  });

  test('opens authored job filters below their triggers and submits their values', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/jobs?category=internship');
    const filterPanel = page.locator('details').filter({ hasText: '筛选职位' });
    const selectLabels = ['招聘类别', '职位类别', '状态', '排序', '个人资料版本', '公司'];
    // 排序方向仅在窄屏显示，不把隐藏控件计入桌面交互和几何断言。
    await expect(filterPanel.locator('[data-authored-select-trigger]:visible')).toHaveCount(
      selectLabels.length,
    );

    for (const label of selectLabels) {
      const currentTrigger = filterPanel.getByRole('combobox', {
        name: label,
        exact: true,
        includeHidden: true,
      });
      await currentTrigger.click();
      const currentListbox = page.getByRole('listbox', { name: label, exact: true });
      await expect(currentListbox).toBeVisible();

      // 展开可能恢复焦点并滚动页面，在同一视口状态比较弹层与触发框位置。
      const triggerBox = await currentTrigger.boundingBox();
      const listboxBox = await currentListbox.boundingBox();
      expect(triggerBox).not.toBeNull();
      expect(listboxBox).not.toBeNull();
      if (triggerBox && listboxBox) {
        expect(listboxBox.width).toBeGreaterThanOrEqual(triggerBox.width - 1);
        expect(Math.abs(listboxBox.x - triggerBox.x)).toBeLessThanOrEqual(1);
        expect(listboxBox.y).toBeGreaterThan(triggerBox.y + triggerBox.height);
      }

      await page.keyboard.press('Escape');
      await expect(currentListbox).toBeHidden();
      await expect(currentTrigger).toBeFocused();
    }

    await filterPanel.getByRole('combobox', { name: '招聘类别' }).click();
    await page.getByRole('option', { name: '校招', exact: true }).click();
    const subfamilyTrigger = filterPanel.getByRole('combobox', { name: '职位类别' });
    await subfamilyTrigger.click();
    await page.getByRole('option', { name: '后端', exact: true }).press('Enter');
    await expect(subfamilyTrigger).toHaveText(/后端/);
    await expect(subfamilyTrigger).toBeFocused();
    await filterPanel.getByRole('combobox', { name: '状态' }).click();
    await page.getByRole('option', { name: '仅在招', exact: true }).click();
    await filterPanel.getByRole('combobox', { name: '排序' }).click();
    await page.getByRole('option', { name: '最近发布', exact: true }).click();
    await filterPanel.getByRole('combobox', { name: '个人资料版本' }).click();
    await page.getByRole('option', { name: '不使用资料匹配', exact: true }).click();
    const search = filterPanel.getByRole('button', { name: '搜索', exact: true });
    const clear = filterPanel.getByRole('link', { name: '清除', exact: true });
    const fieldBox = await filterPanel.getByRole('combobox', { name: '排序' }).boundingBox();
    const searchBox = await search.boundingBox();
    const clearBox = await clear.boundingBox();
    expect(searchBox?.width ?? Infinity).toBeLessThan(fieldBox?.width ?? 0);
    expect(clearBox?.width ?? Infinity).toBeLessThan(fieldBox?.width ?? 0);
    expect(searchBox?.height ?? Infinity).toBeLessThan(fieldBox?.height ?? 0);
    expect(clearBox?.height ?? Infinity).toBeLessThan(fieldBox?.height ?? 0);
    await search.click();
    await expect
      .poll(() => {
        const parameters = new URL(page.url()).searchParams;
        return {
          category: parameters.get('category'),
          subfamily: parameters.get('subfamily'),
          status: parameters.get('status'),
          sort: parameters.get('sort'),
          profile: parameters.get('profile'),
        };
      })
      .toEqual({
        category: 'campus',
        subfamily: '后端',
        status: 'active',
        sort: 'published_desc',
        profile: '',
      });

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(
      filterPanel.getByRole('combobox', { name: '排序方向', exact: true }),
    ).toBeVisible();
    await subfamilyTrigger.click();
    const listbox = page.getByRole('listbox');
    await expect(listbox).toBeVisible();
    const narrowBox = await listbox.boundingBox();
    expect(narrowBox).not.toBeNull();
    if (narrowBox) {
      expect(narrowBox.x).toBeGreaterThanOrEqual(0);
      expect(narrowBox.x + narrowBox.width).toBeLessThanOrEqual(390);
    }
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
  });

  test('selects jobs and explicitly queues a rules score', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 900 });
    await page.goto('/jobs');
    await page.getByLabel('选择职位：大模型应用实习生').first().check();
    const scoreTrigger = page.getByRole('button', { name: '批量评分（1）' });
    await scoreTrigger.click();
    const scorePanel = page.getByRole('dialog', { name: '选择评分方式' });
    await expect(scorePanel).toBeVisible();
    const triggerBox = await scoreTrigger.boundingBox();
    const panelBox = await scorePanel.boundingBox();
    expect(triggerBox).not.toBeNull();
    expect(panelBox).not.toBeNull();
    if (triggerBox && panelBox) expect(Math.abs(panelBox.y - triggerBox.y)).toBeLessThan(12);
    const accepted = page.waitForResponse(
      (response) => response.url().includes('/api/jobs/') && response.url().endsWith('/match'),
    );
    await scorePanel.getByRole('button', { name: /^规则评分/ }).click();
    expect((await accepted).status()).toBe(202);
    const toast = page.getByRole('region', { name: '通知', exact: true }).getByRole('status');
    await expect(toast).toContainText('已创建规则评分任务，共 1 个职位');
    await expect(toast).toHaveCSS('position', 'static');
    await expect(page.getByRole('region', { name: '通知', exact: true })).toHaveCSS(
      'position',
      'fixed',
    );
    expect(
      Math.abs(((await scoreTrigger.boundingBox())?.y ?? 0) - (triggerBox?.y ?? 0)),
    ).toBeLessThanOrEqual(1);
    await expect(toast).toBeHidden({ timeout: 4_500 });
  });

  test('queues two selected jobs as one batch task', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 900 });
    await page.goto('/jobs');
    const choices = page.getByRole('checkbox', { name: /^选择职位：/ });
    await choices.nth(0).check();
    await choices.nth(1).check();
    await page.getByRole('button', { name: '批量评分（2）' }).click();
    const accepted = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/jobs/match') && response.request().method() === 'POST',
    );
    await page
      .getByRole('dialog', { name: '选择评分方式' })
      .getByRole('button', { name: /^规则评分/ })
      .click();
    const response = await accepted;
    expect(response.status()).toBe(202);
    const body = (await response.json()) as { data: unknown[] };
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({ task: { taskType: 'match.score-batch' } });
    await page.goto('/tasks?type=match.score-batch');
    const loaded = page.waitForResponse((response) => response.url().includes('/api/tasks/'));
    await page.getByRole('button', { name: '批量职位评分', exact: true }).first().click();
    expect((await loaded).status()).toBe(200);
    const detail = page.getByRole('dialog', { name: '任务详情' });
    await expect(detail.locator('dt').first()).toHaveText('ID');
    // 夹具不启动 Worker：等待调度时显示文字，仅执行中才显示批次进度。
    await expect(detail.getByText('等待中', { exact: true })).toBeVisible();
    await expect(detail.getByRole('progressbar', { name: '批量任务进度' })).toHaveCount(0);
  });

  test('restores a reload toast exactly once', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => {
      // 在旧文档离开时写入，避免其延迟挂载的通知组件抢先消费测试数据。
      window.addEventListener(
        'pagehide',
        () => {
          sessionStorage.setItem(
            'jobhunter.toast.after-reload',
            JSON.stringify({ message: '跨刷新通知测试。', tone: 'success' }),
          );
        },
        { once: true },
      );
    });
    const restoredToast = page
      .getByRole('region', { name: '通知', exact: true })
      .getByRole('status')
      .filter({ hasText: '跨刷新通知测试。' });
    await page.reload({ waitUntil: 'commit' });
    await expect(restoredToast).toBeVisible();
    await expect(restoredToast.locator('svg')).toHaveCount(2);
    await expect(restoredToast).not.toContainText('✓');
    await expect(
      restoredToast.getByRole('button', { name: '关闭通知' }).locator('svg'),
    ).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem('jobhunter.toast.after-reload')))
      .toBeNull();
    await restoredToast.getByRole('button', { name: '关闭通知' }).click();
    await expect(restoredToast).toBeHidden();
    await page.reload();
    await expect(restoredToast).toHaveCount(0);
  });

  test('shares job rows and selection across desktop and mobile without duplicating links', async ({
    page,
  }) => {
    await page.goto('/jobs');
    const checkbox = page.getByRole('checkbox', { name: '选择职位：AI 产品实习生' });
    const detail = page.getByRole('link', { name: '查看职位详情：AI 产品实习生' });
    await checkbox.check();
    const element = await checkbox.elementHandle();
    await page.setViewportSize({ width: 390, height: 850 });
    await expect(checkbox).toBeChecked();
    expect(await element.evaluate((input) => input.isConnected)).toBe(true);
    await expect(detail).toHaveCount(1);
    await expect(page.getByRole('button', { name: '批量评分（1）' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await detail.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/jobs\/[^?]+\?/, { timeout: 45_000 });
  });

  test('keeps job actions aligned and exposes complete truncated locations', async ({ page }) => {
    await page.goto('/jobs');
    const headers = page.getByRole('columnheader');
    await expect(headers.filter({ hasText: '公司' })).toHaveCount(1);
    await expect(headers.filter({ hasText: '地点' })).toHaveCount(1);
    await expect(page.getByText('类别未注明')).toHaveCount(0);

    const row = page.getByRole('row').filter({ hasText: 'AI 产品实习生' });
    const titleLink = row.getByRole('link', { name: 'AI 产品实习生', exact: true });
    await expect(titleLink).toHaveAttribute(
      'href',
      'https://careers.tencent.com/campus/ai-product-intern',
    );
    await expect(titleLink).toHaveAttribute('target', '_blank');
    await expect(titleLink).toHaveAttribute('rel', 'noopener noreferrer');
    const cells = row.getByRole('cell');
    await expect(cells).toHaveCount(7);
    for (let index = 0; index < 7; index += 1) {
      await expect(cells.nth(index)).toHaveCSS('vertical-align', 'middle');
    }
    await expect(row.getByText('查看详情', { exact: true })).toHaveCount(0);
    await expect(row.getByRole('link', { name: /查看职位详情/ })).toBeVisible();
    const applyBox = await row.getByRole('link', { name: '投递' }).boundingBox();
    const scoreBox = await row.getByRole('button', { name: '评分' }).boundingBox();
    expect(applyBox?.y).toBe(scoreBox?.y);

    const location = row.locator('.location-truncate');
    await expect(location).not.toHaveAttribute('title', /.*/);
    await expect(location).toHaveAttribute('aria-label', /中关村软件园/);
    await location.hover();
    await expect(location.getByRole('tooltip')).toHaveCSS('opacity', '1');
    await page.mouse.move(0, 0);
    await location.focus();
    await expect(location.getByRole('tooltip')).toHaveCSS('opacity', '1');
  });

  test('queues an idempotent source sync without waiting for collection', async ({
    page,
  }, testInfo) => {
    await page.clock.install();
    // 分页位置随行业包公司数改变，使用受控页容量找公司，不硬编码页号。
    await page.goto('/sources?pageSize=100');
    const sourceCard = page.locator('[data-company-source-card]').filter({
      has: page.getByRole('heading', { name: '腾讯', exact: true }),
    });
    await expect(sourceCard).toHaveCount(1);
    // 1、公司卡片是唯一完整容器；总览和指标条不得再次形成带外框的小卡片。
    const overview = sourceCard.getByRole('region', { name: '腾讯全部渠道总览' });
    await expect(overview.getByRole('heading')).toHaveCount(0);
    await expect(sourceCard.getByText('选择具体渠道可查看同步运行、统计和计划设置。')).toHaveCount(
      0,
    );
    await expect(
      sourceCard.getByRole('combobox', { name: '腾讯招聘渠道', exact: true }),
    ).toHaveJSProperty('tagName', 'BUTTON');
    await expect(overview).toHaveCSS('border-top-width', '0px');
    await expect(overview).toHaveCSS('border-left-width', '0px');
    await expect(overview).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    const overviewMetrics = overview.locator('dl');
    await expect(overviewMetrics).toHaveCSS('border-left-width', '0px');
    await expect(overviewMetrics).toHaveCSS('border-right-width', '0px');
    await expect(overviewMetrics).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await sourceCard.screenshot({ path: testInfo.outputPath('source-card-flat.png') });
    const sync = sourceCard.getByRole('button', { name: /^立即同步 / });
    await expect(sync).toBeEnabled();
    await expect(sync.locator('svg')).toBeVisible();
    await sync.hover();
    await expect(sync.getByRole('tooltip', { name: '立即同步' })).toBeVisible();
    const sourceHeader = sourceCard.locator('[data-company-source-header]');
    const sourceCardBox = await sourceCard.boundingBox();
    const syncBox = await sync.boundingBox();
    const channelHealth = sourceHeader.locator('[data-company-channel-health]');
    const channelHealthBox = await channelHealth.boundingBox();
    expect(syncBox).not.toBeNull();
    expect(channelHealthBox).not.toBeNull();
    expect(sourceCardBox).not.toBeNull();
    if (sourceCardBox) expect(sourceCardBox.height).toBeLessThan(560);
    await expect(sourceCard).toHaveAttribute(
      'data-health-status',
      /^(healthy|unknown|degraded|unhealthy)$/,
    );
    await expect(channelHealth).toHaveAttribute(
      'data-company-channel-health',
      /^(healthy|unknown|degraded|unhealthy)$/,
    );
    // 当前夹具启用校招；内置腾讯尚无运行记录，健康状态应为未知。
    await expect(channelHealth).toHaveAttribute('data-company-active-channel', 'campus');
    await expect(channelHealth).toHaveAttribute('data-company-channel-health', 'unknown');
    await expect(channelHealth).toContainText('未知');
    expect(
      await sourceCard.evaluate((element) => getComputedStyle(element).boxShadow),
    ).not.toContain('inset');
    const selectorBox = await sourceHeader.locator('[data-company-channel-selector]').boundingBox();
    const actionsBox = await sourceHeader
      .locator('[data-company-source-header-actions]')
      .boundingBox();
    expect(selectorBox).not.toBeNull();
    expect(actionsBox).not.toBeNull();
    if (selectorBox && actionsBox) {
      expect(
        Math.abs(selectorBox.y + selectorBox.height / 2 - (actionsBox.y + actionsBox.height / 2)),
      ).toBeLessThan(1);
    }
    await sync.click();
    // 首次访问真实 API 会触发开发编译，等操作结束后再读取短暂的通知。
    await expect(sync).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 });
    await expect(
      page.getByRole('region', { name: '通知', exact: true }).getByRole('status'),
    ).toContainText('同步任务已创建');
    expect(
      await page
        .getByRole('region', { name: '通知', exact: true })
        .getByRole('status')
        .evaluate((element) => getComputedStyle(element).animationName),
    ).toContain('toast-in');
    const firstFeedback = await page
      .getByRole('region', { name: '通知', exact: true })
      .getByRole('status')
      .textContent();

    await sync.click();
    await expect(
      page.getByRole('region', { name: '通知', exact: true }).getByRole('status'),
    ).toContainText('同步任务已创建');
    await expect(
      page.getByRole('region', { name: '通知', exact: true }).getByRole('status'),
    ).toHaveText(firstFeedback ?? '');

    // 通知只有 120ms 的退出动画；冻结浏览器计时，避免断言往返时通知已被移除。
    const toast = page.getByRole('region', { name: '通知', exact: true }).getByRole('status');
    await toast.hover();
    await page.clock.pauseAt(new Date(Date.now() + 100));
    await toast.getByRole('button', { name: '关闭通知' }).click();
    await expect(toast).toHaveAttribute('data-state', 'closing');
    expect(await toast.evaluate((element) => getComputedStyle(element).animationName)).toContain(
      'toast-out',
    );
    await page.clock.runFor(120);
    await expect(toast).toBeHidden();

    await sourceCard.getByRole('combobox', { name: '腾讯招聘渠道', exact: true }).click();
    await page.getByRole('option', { name: '实习', exact: true }).click();
    const sourcePanel = sourceCard.locator('[data-company-source-panel]').first();
    await expect(sourcePanel.getByRole('heading', { name: '实习渠道', exact: true })).toHaveCount(
      0,
    );
    await expect(sourcePanel.locator('header a')).toBeVisible();
    await expect(sourcePanel.locator('header a')).toHaveAttribute('target', '_blank');
    await expect(sourcePanel.locator('header a')).toHaveCSS('text-overflow', 'ellipsis');
    await expect(sourcePanel.locator('header a')).toHaveCSS('white-space', 'nowrap');
    await expect(sourcePanel.locator('header a')).toHaveCSS('text-align', 'left');
    await expect(sourcePanel.locator('header a')).toHaveCSS('font-size', '16px');
    await expect(sourcePanel.locator('header a')).toHaveAttribute(
      'title',
      (await sourcePanel.locator('header a').getAttribute('href')) ?? '',
    );
    await expect(sourcePanel.locator('header a')).toHaveText('腾讯实习招聘');
    await expect(sourcePanel).toHaveCSS('border-top-width', '0px');
    await expect(sourcePanel).toHaveCSS('border-left-width', '0px');
    await expect(sourcePanel).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(channelHealth).toHaveAttribute('data-company-channel-health', 'unknown');
    await expect(channelHealth).toContainText('未知');
    await expect(channelHealth).not.toContainText('实习');
    await expect(channelHealth).toHaveAttribute('data-company-active-channel', 'campus');
  });

  test('separates official and platform recruitment sources', async ({ page }) => {
    await page.goto('/sources');
    await expect(page.getByRole('heading', { name: /官网来源/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /官网来源/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByRole('link', { name: /统一招聘平台/ })).toBeVisible();

    const tabs = page.getByRole('navigation', { name: '招聘来源分类' });
    const allSync = page.getByRole('button', { name: '全部同步 全部官网来源' });
    const search = page.getByRole('searchbox', { name: '搜索公司' });
    await expect(allSync.locator('svg')).toBeVisible();
    const tabsBox = await tabs.boundingBox();
    const allSyncBox = await allSync.boundingBox();
    const searchBox = await search.boundingBox();
    expect(tabsBox).not.toBeNull();
    expect(allSyncBox).not.toBeNull();
    expect(searchBox).not.toBeNull();
    if (tabsBox && allSyncBox && searchBox) {
      expect(allSyncBox.y).toBeGreaterThan(tabsBox.y + tabsBox.height);
      expect(searchBox.y).toBeGreaterThan(tabsBox.y + tabsBox.height);
      expect(
        Math.abs(searchBox.y + searchBox.height / 2 - (allSyncBox.y + allSyncBox.height / 2)),
      ).toBeLessThan(1);
    }
    await allSync.focus();
    await expect(allSync.getByRole('tooltip', { name: '全部同步' })).toBeVisible();
    await allSync.click();
    await expect(allSync).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 });
    await expect(
      page.getByRole('region', { name: '通知', exact: true }).getByRole('status'),
    ).toContainText('同步任务');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(allSync).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      )
      .toBe(true);

    await page.getByRole('link', { name: /统一招聘平台/ }).click();
    await expect(page).toHaveURL(/channel=platform/);
    await expect(page.getByRole('combobox', { name: '招聘平台选择' })).toHaveText('BOSS 直聘');
    await expect(page.getByRole('heading', { name: 'BOSS 直聘', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /统一招聘平台/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('在线简历维护匹配词，保留已有技能证据和投递正文', async ({ page }) => {
    await page.goto('/profile');
    const professional = page.getByRole('textbox', { name: '专业技能', exact: true });
    const original = await professional.inputValue();
    const toggle = page.locator('#resume-skills summary');
    const skills = page.getByRole('textbox', { name: '匹配技能', exact: true });
    const domains = page.getByRole('textbox', { name: '行业领域', exact: true });
    await expect(skills).toBeHidden();
    await toggle.click();
    await expect(skills).toHaveValue('TypeScript');
    await expect(domains).toHaveValue('大模型应用、Agent');
    await skills.fill('SQL，TypeScript、SQL');
    await domains.fill('大模型应用\n搜索推荐');
    await page.locator('#resume-skills').screenshot({
      path: test.info().outputPath('profile-keywords.png'),
    });
    await expect(professional).toHaveValue(original);
    await page.getByRole('button', { name: '保存简历' }).click();
    await expect(page.getByRole('heading', { name: '当前版本 V2' })).toBeVisible();
    await toggle.click();
    await expect(skills).toHaveValue('SQL、TypeScript');
    await expect(domains).toHaveValue('大模型应用、搜索推荐');
    const saved = await page.request.get('/api/profile');
    expect(await saved.json()).toMatchObject({
      data: {
        detail: {
          current: {
            effective: {
              professionalSkills: original,
              skills: [
                { name: 'SQL', level: null, evidence: [] },
                {
                  name: 'TypeScript',
                  level: 'proficient',
                  evidence: [{ source: 'resume', quote: 'TypeScript Agent 项目' }],
                },
              ],
            },
          },
        },
      },
    });
  });

  test('keeps the resume section outline visible, current and responsive', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1100 });
    await page.goto('/profile');
    const outline = page.getByRole('navigation', { name: '在线简历章节' });
    const resumeDocument = page.locator('[data-resume-edit-document]');

    await expect(outline.getByRole('link')).toHaveCount(11, { timeout: 30_000 });
    await expect(outline.getByRole('link', { name: '基本信息' })).toHaveAttribute(
      'aria-current',
      'location',
    );
    const desktopOutlineBox = await outline.boundingBox();
    const desktopDocumentBox = await resumeDocument.boundingBox();
    expect(desktopOutlineBox).not.toBeNull();
    expect(desktopDocumentBox).not.toBeNull();
    if (desktopOutlineBox && desktopDocumentBox) {
      expect(desktopOutlineBox.x).toBeGreaterThan(desktopDocumentBox.x + desktopDocumentBox.width);
    }

    await page.locator('#resume-projects').evaluate((element) => {
      element.scrollIntoView({ block: 'start' });
    });
    await expect(outline.getByRole('link', { name: '项目经历' })).toHaveAttribute(
      'aria-current',
      'location',
    );
    await expect(outline).toHaveCSS('position', 'sticky');
    expect((await outline.boundingBox())?.y).toBeLessThan(24);

    const worksLink = outline.getByRole('link', { name: '作品', exact: true });
    const competitionsLink = outline.getByRole('link', { name: '竞赛', exact: true });
    await worksLink.click();
    await expect(page).toHaveURL(/#resume-works$/);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => {
              resolve();
            });
          });
        }),
    );
    await expect(worksLink).toHaveAttribute('aria-current', 'location');
    await expect(competitionsLink).not.toHaveAttribute('aria-current', 'location');
    await expect
      .poll(() =>
        page.locator('[data-resume-edit-document] > section').evaluateAll((sections) => {
          return sections.find((section) => section.getBoundingClientRect().top >= 0)?.id;
        }),
      )
      .toBe('resume-works');

    const collapseOutline = outline.getByRole('button', { name: '收起章节目录' });
    await collapseOutline.hover();
    await expect(collapseOutline).toHaveCSS('background-color', 'rgb(231, 240, 234)');
    await expect(collapseOutline).toHaveCSS('color', 'rgb(22, 58, 40)');
    await collapseOutline.focus();
    await page.keyboard.press('Enter');
    await expect(outline.getByRole('link')).toHaveCount(0);
    const expandOutline = outline.getByRole('button', { name: '展开章节目录' });
    expect((await outline.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(80);
    expect((await outline.locator('strong').boundingBox())?.height ?? Infinity).toBeLessThan(24);
    await expect(expandOutline).toBeFocused();
    await expandOutline.click();
    await expect(outline.getByRole('link')).toHaveCount(11);

    await page.setViewportSize({ width: 390, height: 844 });
    const mobileOutlineBox = await outline.boundingBox();
    const mobileDocumentBox = await resumeDocument.boundingBox();
    expect(mobileOutlineBox).not.toBeNull();
    expect(mobileDocumentBox).not.toBeNull();
    if (mobileOutlineBox && mobileDocumentBox) {
      expect(Math.abs(mobileOutlineBox.x - mobileDocumentBox.x)).toBeLessThan(1);
      expect(Math.abs(mobileOutlineBox.width - mobileDocumentBox.width)).toBeLessThan(1);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      ),
    ).toBe(false);
  });

  test('edits, previews and saves every resume section as one version', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/profile');
    const currentVersionHeading = page.getByRole('heading', { name: /^当前版本 V\d+$/ });
    const currentVersion = Number(
      (await currentVersionHeading.textContent())?.replace('当前版本 V', ''),
    );
    await expect(page.getByRole('heading', { name: '在线简历' })).toBeVisible();
    const outline = page.getByRole('navigation', { name: '在线简历章节' });
    await expect(outline.getByRole('link')).toHaveCount(11);
    await expect(page.getByRole('heading', { name: '基本信息' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '教育经历' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '作品' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '竞赛' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '证书' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '语言能力' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '专业技能' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '自我评价' })).toBeVisible();
    await expect(page.getByText('RESUME SECTION')).toHaveCount(0);
    const schoolField = page.getByLabel('学校').locator('..');
    const dateRangeField = page.locator('#resume-education [data-resume-date-range]').first();
    const schoolBox = await schoolField.boundingBox();
    const dateRangeBox = await dateRangeField.boundingBox();
    expect(dateRangeBox?.width ?? 0).toBeGreaterThanOrEqual(schoolBox?.width ?? 0);
    const majorInput = page.getByLabel('专业', { exact: true });
    const dateRangeTitle = dateRangeField.locator('[data-resume-date-range-title]');
    await expect(dateRangeTitle).toHaveCSS('font-weight', '400');
    const dateGap = await dateRangeField.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).rowGap),
    );
    const majorGap = await majorInput
      .locator('..')
      .evaluate((element) => Number.parseFloat(getComputedStyle(element).rowGap));
    expect(dateGap).toBeGreaterThan(4);
    expect(Math.abs(dateGap - majorGap)).toBeLessThan(0.1);
    await expect(dateRangeField.getByPlaceholder('YYYY-MM-DD')).toHaveCount(2);

    await page.setViewportSize({ width: 390, height: 844 });
    const basicSection = page.locator('#resume-basic');
    const defaultSectionBackground = await basicSection.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    );
    await basicSection.hover();
    await expect(basicSection).not.toHaveCSS('background-color', defaultSectionBackground);
    const firstStartDate = page.getByRole('textbox', { name: '开始日期', exact: true }).first();
    const firstEndDate = page.getByRole('textbox', { name: '结束日期', exact: true }).first();
    await expect(firstStartDate).toHaveAttribute('readonly', '');
    await expect(page.getByText('无准确日期时可填写预计日期')).toHaveCount(0);
    await expect(page.getByText('开始日期')).toHaveCount(0);
    await expect(page.getByText('结束日期')).toHaveCount(0);
    const startBox = await firstStartDate.boundingBox();
    const endBox = await firstEndDate.boundingBox();
    expect(Math.abs((startBox?.width ?? 0) - (endBox?.width ?? 0))).toBeLessThan(1);

    await page.getByLabel('姓名').fill('测试候选人');
    await page
      .getByRole('textbox', { name: '专业技能' })
      .fill('熟练使用 TypeScript、React，并具备 Agent 应用开发经验。');
    await page.getByRole('textbox', { name: '自我评价' }).fill('关注产品价值与工程质量。');
    await page.getByRole('button', { name: '添加证书' }).click();
    await page.getByLabel('证书名称').fill('云计算证书');
    await expect(page.getByLabel('取得时间')).toHaveAttribute('type', 'date');
    await page.getByLabel('取得时间').fill('2026-05-20');
    await page.getByRole('button', { name: '添加作品' }).click();
    await page.getByRole('button', { name: '添加经历' }).click();
    await page.getByRole('button', { name: '添加项目' }).click();
    const startDates = page.getByRole('textbox', { name: '开始日期', exact: true });
    const endDates = page.getByRole('textbox', { name: '结束日期', exact: true });
    await expect(startDates).toHaveCount(3);
    await expect(endDates).toHaveCount(3);
    const chosenRanges: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const startDate = startDates.nth(index);
      const endDate = endDates.nth(index);
      const chosen: string[] = [];
      for (const [control, label, day] of [
        [startDate, '开始日期', index + 2],
        [endDate, '结束日期', index + 12],
      ] as const) {
        await control.click();
        const calendar = page.getByRole('dialog', { name: `${label}日历`, exact: true });
        const box = await calendar.boundingBox();
        const controlBox = await control.boundingBox();
        expect(Math.abs((box?.width ?? 0) - (controlBox?.width ?? 999))).toBeLessThanOrEqual(1);
        const date = calendar.getByRole('button', {
          name: new RegExp(`^\\d{4}-\\d{2}-${String(day).padStart(2, '0')}$`),
        });
        const dateValue = await date.getAttribute('aria-label');
        await date.click();
        await expect(control).toHaveValue(dateValue ?? '');
        expect(
          await control.evaluate((element) => element.scrollWidth <= element.clientWidth),
        ).toBe(true);
        chosen.push(dateValue ?? '');
      }
      chosenRanges.push(chosen.join(' — '));
    }
    await expect(page.getByRole('textbox', { name: '项目描述' })).toBeVisible();
    await expect(page.getByText('项目成果')).toHaveCount(0);
    const previewButton = page.getByRole('button', { name: '预览' });
    await expect(previewButton.locator('svg')).toHaveCount(0);
    const saveButton = page.getByRole('button', { name: '保存简历' });
    await previewButton.hover();
    const previewBackground = await previewButton.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    );
    await saveButton.hover();
    const saveBackground = await saveButton.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    );
    expect(previewBackground).not.toBe(saveBackground);
    await previewButton.click();
    const dialog = page.getByRole('dialog', { name: '简历预览' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: '测试候选人' })).toBeVisible();
    await expect(dialog.getByRole('heading', { name: '证书' })).toBeVisible();
    await expect(dialog.getByRole('heading', { name: '专业技能' })).toBeVisible();
    await expect(dialog.getByText(/熟练使用 TypeScript/)).toBeVisible();
    await expect(dialog.getByText('云计算证书')).toBeVisible();
    await expect(dialog.getByText('2026-05-20')).toBeVisible();
    for (const range of chosenRanges) {
      await expect(dialog.getByText(range, { exact: false })).toBeVisible();
    }
    await expect(dialog.getByRole('heading', { name: '作品' })).toHaveCount(0);
    const closePreview = dialog.getByRole('button', { name: '关闭预览' });
    await closePreview.hover();
    const closeIconColor = await page.evaluate(() => {
      // 1、关闭图标按最新图标规范使用红色，使用语义令牌避免固化旧主题 RGB。
      const probe = document.createElement('span');
      probe.style.color = 'var(--danger)';
      document.body.append(probe);
      const expected = getComputedStyle(probe).color;
      probe.remove();
      return expected;
    });
    await expect(closePreview).toHaveCSS('color', closeIconColor);
    await expect(closePreview).not.toHaveCSS('background-color', saveBackground);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(previewButton).toBeFocused();

    const documentBeforeSave = await page.evaluate(() => performance.timeOrigin);
    await page.getByRole('button', { name: '保存简历' }).click();
    await expect(
      page.getByRole('heading', { name: `当前版本 V${String(currentVersion + 1)}` }),
    ).toBeVisible({ timeout: 20_000 });
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentBeforeSave);
    const savedToast = page
      .getByRole('region', { name: '通知', exact: true })
      .getByRole('status')
      .filter({ hasText: '结构化简历已保存为新版本。' });
    await expect(savedToast).toBeVisible();
    await savedToast.getByRole('button', { name: '关闭通知' }).click();
    await expect(savedToast).toBeHidden();
    await page.reload();
    await expect(savedToast).toHaveCount(0);
    await expect(page.getByLabel('姓名')).toHaveValue('测试候选人');
    await expect(page.getByRole('heading', { name: '项目经历' })).toBeVisible();
    // 按所选格式展示解析方式与扫描件处理建议。
    const upload = page.getByRole('region', { name: '导入简历' });
    const dropzone = upload.locator('[data-resume-dropzone]');
    await expect(dropzone).toContainText('PDF、DOCX、JPG、PNG');
    await dropzone.drop({
      files: { name: '简历.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('fixture') },
    });
    await expect(upload.getByText(/后台 OCR 识别中英文/)).toBeVisible();
    await dropzone.drop({
      files: { name: '简历.pdf', mimeType: 'application/pdf', buffer: Buffer.from('fixture') },
    });
    await expect(upload.getByText(/扫描件请使用 JPG 或 PNG/)).toBeVisible();
  });

  test('saves partially completed resume entries with stable placeholder names', async ({
    page,
  }) => {
    await page.goto('/profile');
    const currentVersionHeading = page.getByRole('heading', { name: /^当前版本 V\d+$/ });
    const currentVersion = Number(
      (await currentVersionHeading.textContent())?.replace('当前版本 V', ''),
    );

    await page.getByRole('button', { name: '添加经历' }).click();
    await page.getByLabel('职位').last().fill('');
    await page.getByLabel('公司 / 组织').last().fill('测试组织');
    await page.getByRole('button', { name: '添加项目' }).click();
    await page.getByLabel('项目名称').last().fill('');
    await page.getByRole('textbox', { name: '项目描述' }).last().fill('保留这段项目描述。');
    await page.getByRole('button', { name: '添加证书' }).click();
    await page.getByLabel('证书名称').last().fill('');
    await page.getByLabel('颁发机构').last().fill('测试机构');

    await page.getByRole('button', { name: '保存简历' }).click();
    await expect(
      page.getByRole('heading', { name: `当前版本 V${String(currentVersion + 1)}` }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.getByLabel('职位').last()).toHaveValue('待填写职位', { timeout: 20_000 });
    await expect(page.getByLabel('项目名称').last()).toHaveValue('待填写项目');
    await expect(page.getByLabel('证书名称').last()).toHaveValue('待填写证书');
  });

  test('previews AI polish suggestions and applies only the selected section to the draft', async ({
    page,
  }) => {
    await page.goto('/profile');
    const sourceVersionId = await page.evaluate(async () => {
      const profileResponse = await fetch('/api/profile');
      const profileBody = (await profileResponse.json()) as {
        data: {
          detail: {
            profile: { id: string };
            current: { id: string; effective: Record<string, unknown> };
          };
        };
      };
      const csrfResponse = await fetch('/api/csrf');
      const csrfBody = (await csrfResponse.json()) as { data: { token: string } };
      const detail = profileBody.data.detail;
      const mutationResponse = await fetch('/api/profile', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          'x-jobhunter-csrf': csrfBody.data.token,
        },
        body: JSON.stringify({
          kind: 'replace',
          profileId: detail.profile.id,
          expectedVersionId: detail.current.id,
          profile: {
            ...detail.current.effective,
            targetRoles: ['研发'],
            projects: [
              {
                name: '任务调度系统',
                role: '后端开发',
                startDate: null,
                endDate: null,
                highlights: ['开发失败任务重试功能'],
                evidence: [],
              },
            ],
          },
        }),
      });
      if (!mutationResponse.ok) throw new Error('Failed to prepare resume polish fixture.');
      const mutationBody = (await mutationResponse.json()) as { data: { current: { id: string } } };
      return mutationBody.data.current.id;
    });
    await page.reload();
    const panel = page.locator('[data-resume-polish]');
    await expect(panel.getByRole('heading', { name: '按求职意向润色经历' })).toBeVisible();
    await expect(panel.getByText('仅优化表达，不新增事实')).toHaveCount(0);
    const panelBox = await panel.boundingBox();
    expect(panelBox?.height).toBeLessThan(220);
    const projectOption = panel.getByLabel('项目经历');
    await expect
      .poll(() =>
        projectOption.evaluate((checkbox) => {
          const style = window.getComputedStyle(checkbox);
          const label = checkbox.closest('label');
          const copy = label?.querySelector('span');
          return {
            checkboxHeight: style.height,
            checkboxWidth: style.width,
            labelHeight: label ? window.getComputedStyle(label).height : '',
            writingMode: copy ? window.getComputedStyle(copy).writingMode : '',
          };
        }),
      )
      .toEqual({
        checkboxHeight: '16px',
        checkboxWidth: '16px',
        labelHeight: '40px',
        writingMode: 'horizontal-tb',
      });
    const projectDescriptions = page.getByRole('textbox', { name: '项目描述' });
    const projectCount = await projectDescriptions.count();
    expect(projectCount).toBeGreaterThan(0);

    const taskId = '018f0000-0000-7000-8000-000000000710';
    const suggestionId = '018f0000-0000-7000-8000-000000000711';
    await page.route('**/api/profile/polish*', async (route) => {
      if (route.request().method() === 'POST') {
        await route.fulfill({
          status: 202,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              suggestionId,
              task: {
                taskId,
                status: 'pending',
                deduplicated: false,
                statusUrl: `/api/profile/polish?task=${taskId}&suggestion=${suggestionId}`,
              },
            },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            suggestionId,
            status: 'succeeded',
            errorSummary: null,
            suggestion: {
              sourceVersionId,
              sections: ['projects'],
              result: {
                workExperience: null,
                projects: Array.from({ length: projectCount }, (_, index) => [
                  `围绕目标岗位优化第 ${String(index + 1)} 项已有项目描述。`,
                ]),
              },
            },
          },
        }),
      });
    });

    await panel.getByRole('button', { name: 'AI 润色', exact: true }).click();
    await expect(panel.getByRole('alert')).toContainText('至少选择一项');
    await projectOption.focus();
    await page.keyboard.press('Space');
    await expect(projectOption).toBeChecked();
    await panel.getByRole('button', { name: 'AI 润色', exact: true }).click();
    await expect(
      page.getByRole('region', { name: '通知', exact: true }).getByText('AI 润色任务已创建。'),
    ).toBeVisible();
    await expect(panel.getByText('预览润色建议')).toBeVisible({ timeout: 5_000 });
    await expect(
      page
        .getByRole('region', { name: '通知', exact: true })
        .getByText('AI 润色建议已生成，请预览后决定是否应用到草稿。'),
    ).toBeVisible();
    await expect(panel.getByText(/围绕目标岗位优化第 1 项已有项目描述/)).toBeVisible();
    await expect(projectDescriptions.first()).not.toHaveValue(/围绕目标岗位优化/);

    await panel.getByRole('button', { name: '应用到草稿' }).click();
    await expect(
      page
        .getByRole('region', { name: '通知', exact: true })
        .getByText('润色建议已应用到草稿，请检查后保存简历。'),
    ).toBeVisible();
    await expect(projectDescriptions.first()).toHaveValue('围绕目标岗位优化第 1 项已有项目描述。');
    await expect(page.getByText('有尚未保存的修改')).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(panel).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
  });

  test('shows queued task and redacted Agent trace diagnostics', async ({ page }) => {
    // 开发 fixture 首次访问来源和任务需要编译两个路由。
    test.setTimeout(90_000);
    const taskDetailsRequests: string[] = [];
    page.on('request', (request) => {
      const pathname = new URL(request.url()).pathname;
      if (request.method() === 'GET' && /^\/api\/tasks\/[^/]+$/.test(pathname))
        taskDetailsRequests.push(pathname);
    });
    await page.goto('/tasks?range=all');
    await expect(page.getByRole('heading', { name: '任务与Agent', exact: true })).toBeVisible();
    const taskFilters = page.getByRole('form', { name: '任务筛选' });
    const refreshControls = taskFilters.locator('[data-task-refresh]');
    await expect(refreshControls.getByRole('button', { name: '立即刷新', exact: true })).toHaveText(
      '',
    );
    await refreshControls.getByRole('button', { name: '暂停自动刷新', exact: true }).click();
    await expect(
      refreshControls.getByRole('button', { name: '恢复自动刷新', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await refreshControls.getByRole('button', { name: '恢复自动刷新', exact: true }).click();
    await expect(taskFilters.locator('select:not([aria-hidden="true"])')).toHaveCount(0);
    await expect(taskFilters.locator('[data-authored-select-trigger]')).toHaveCount(3);
    await taskFilters.getByRole('combobox', { name: '状态' }).click();
    await page.getByRole('option', { name: '失败', exact: true }).click();
    await taskFilters.getByRole('button', { name: '搜索', exact: true }).click();
    await expect(page).toHaveURL(/(?:\?|&)status=failed(?:&|$)/);
    await page.goto('/tasks?range=all');
    const taskTitle = page.getByRole('button', { name: '来源同步' }).first();
    await expect(taskTitle).toBeVisible();
    await expect(page.getByRole('button', { name: '职位分析' })).toBeVisible();
    await expect(page.getByRole('button', { name: '招聘邮件分析' })).toBeVisible();
    const failedAgent = page.locator('[data-agent-section]').getByRole('row').filter({
      hasText: '招聘邮件分析',
    });
    await expect(failedAgent).toContainText('失败');
    await expect(failedAgent).not.toContainText('未知错误');
    await expect(failedAgent).not.toContainText('unknown');
    const titleColor = await taskTitle.evaluate((element) => getComputedStyle(element).color);
    await taskTitle.hover();
    await expect(taskTitle).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect
      .poll(() => taskTitle.evaluate((element) => getComputedStyle(element).color))
      .not.toBe(titleColor);
    const taskTable = page.getByRole('table', { name: '后台任务列表' });
    await expect(taskTable.getByRole('columnheader').first()).toHaveCSS('text-align', 'center');
    await expect(taskTable.getByRole('cell').first()).toHaveCSS('text-align', 'center');
    await expect(taskTable.getByRole('cell').first()).toHaveCSS('vertical-align', 'middle');

    await expect(taskTitle).toHaveCSS('text-decoration-line', 'none');
    expect(taskDetailsRequests).toHaveLength(0);
    await taskTable
      .getByRole('row')
      .filter({ has: taskTitle })
      .getByRole('cell')
      .nth(1)
      .click({ position: { x: 4, y: 4 } });
    const taskDetail = page.getByRole('dialog', { name: '任务详情' });
    await expect(taskDetail.getByText('创建时间', { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    expect(taskDetailsRequests).toHaveLength(1);
    await page.keyboard.press('Escape');
    await taskTitle.click();
    await expect(taskDetail.getByText('创建时间', { exact: true })).toBeVisible();
    expect(taskDetailsRequests).toHaveLength(2);
    expect(taskDetailsRequests[1]).toBe(taskDetailsRequests[0]);
    await page.keyboard.press('Escape');
    const agentTitle = page.getByRole('button', { name: '职位分析' });
    await expect(agentTitle).toHaveCSS('text-decoration-line', 'none');
    await page
      .getByRole('row')
      .filter({ has: agentTitle })
      .getByRole('cell')
      .nth(1)
      .click({ position: { x: 4, y: 4 } });
    await expect(page.getByRole('heading', { name: 'Agent 运行详情' })).toBeVisible();
    const toolTable = page.getByRole('table', { name: '工具调用' });
    // 首次展开会按需请求详情，开发 fixture 还需冷编译该 API。
    await expect(toolTable.getByText('fixture.lookup', { exact: true }).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(toolTable).toBeVisible();
  });

  test('仅在任务详情中为连接故障显示检查网络或代理的建议', async ({ page }) => {
    const note = '请检查网络连接或代理设置，然后重试。';
    const errorSummary = '连接已中断。';
    await page.route(/\/api\/tasks\/[^/?]+$/, async (route) => {
      const response = await route.fetch();
      const { data } = (await response.json()) as { data: Record<string, unknown> };
      await route.fulfill({
        response,
        json: {
          data: {
            ...data,
            status: 'failed',
            diagnostic: null,
            sourceSync: null,
            errorCategory: 'network_temporary',
            errorSummary,
          },
        },
      });
    });
    await page.goto('/tasks?range=all');
    const table = page.getByRole('table', { name: '后台任务列表' });
    const title = table.getByRole('button', { name: '来源同步' }).first();
    const detail = page.getByRole('dialog', { name: '任务详情' });
    await title.click();
    await expect(detail.getByText(errorSummary, { exact: true })).toBeVisible();
    await expect(detail.getByText(note, { exact: true })).toBeVisible();
    await detail.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(detail).toBeHidden();
    await expect(table.getByText(note, { exact: true })).toHaveCount(0);
  });

  test('reuses diagnostic rows and their actions at mobile width', async ({ page }) => {
    await page.goto('/tasks?range=all');
    await page.getByRole('button', { name: '暂停自动刷新' }).click();
    const taskList = page.getByRole('table', { name: '后台任务列表' });
    const agentList = page.getByRole('table', { name: 'Agent 运行列表' });
    for (const section of ['[data-task-section]', '[data-agent-section]']) {
      const list = page.locator(section);
      const rows = list.locator('tbody tr:has([data-record-details])');
      expect(await rows.count()).toBeGreaterThan(0);
      await expect(list.locator('[data-record-details]')).toHaveCount(await rows.count());
    }
    const taskTitle = taskList.getByRole('button', { name: '来源同步' }).first();
    const original = await taskTitle.elementHandle();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(taskTitle).toBeVisible();
    expect(await taskTitle.evaluate((element, desktop) => element === desktop, original)).toBe(
      true,
    );
    await expect(taskList.getByRole('button', { name: /^取消任务/ }).first()).toBeVisible();
    await taskTitle.focus();
    await page.keyboard.press('Enter');
    const detail = page.getByRole('dialog', { name: '任务详情' });
    await expect(detail).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(detail).toBeHidden();
    await expect(taskTitle).toBeFocused();
    await expect(agentList.getByRole('button', { name: '职位分析' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
  });

  test('reports task retry and cancel results through the global toast', async ({ page }) => {
    let attempts = 0;
    await page.route(/\/api\/tasks\/[^/]+\/(?:cancel|retry)$/, async (route) => {
      attempts += 1;
      await route.fulfill({
        status: attempts === 1 ? 500 : 200,
        contentType: 'application/json',
        body: JSON.stringify(
          attempts === 1 ? { error: { message: '模拟任务操作失败。' } } : { data: {} },
        ),
      });
    });
    await page.goto('/tasks?range=all');
    // 先确认同页客户端交互已就绪，再点击不会触发原生导航的按钮。
    const pause = page.getByRole('button', { name: '暂停自动刷新' });
    await expect(async () => {
      if (await pause.isVisible()) await pause.click();
      await expect(page.getByRole('button', { name: '恢复自动刷新' })).toBeVisible({
        timeout: 500,
      });
    }).toPass({ timeout: 10_000 });
    const action = page.getByRole('button', { name: /^(?:取消|重试)任务 / }).first();
    await expect(action).toBeVisible();
    const actionBox = await action.boundingBox();

    await action.click();
    const toastViewport = page.getByLabel('通知', { exact: true });
    const errorToast = toastViewport.getByRole('alert');
    await expect(errorToast).toContainText('模拟任务操作失败。');
    await expect(toastViewport).toHaveCSS('position', 'fixed');
    expect(Math.abs(((await action.boundingBox())?.y ?? 0) - (actionBox?.y ?? 0))).toBeLessThan(1);
    await errorToast.getByRole('button', { name: '关闭通知' }).click();
    await expect(errorToast).toBeHidden();

    await action.click();
    await expect(
      page.getByRole('region', { name: '通知', exact: true }).getByRole('status'),
    ).toContainText(/任务已重新入队|取消请求已提交/);
  });

  test('requires confirming a target role before source sync', async ({ page }) => {
    await page.goto('/sources');
    const csrf = await page.request.get('/api/csrf');
    const {
      data: { token },
    } = (await csrf.json()) as { data: { token: string } };
    const profilesResponse = await page.request.get('/api/profile');
    const {
      data: { profiles },
    } = (await profilesResponse.json()) as {
      data: { profiles: { id: string }[] };
    };
    const originals: { id: string; targetRoles: string[] }[] = [];

    /** 读取当前版本后修改意向，避免恢复时使用已过期的版本号。 */
    const setRoles = async (id: string, targetRoles: string[]): Promise<void> => {
      // 1. 使用最新版本执行乐观锁写入，仅操作临时测试画像。
      const response = await page.request.get(`/api/profile?profile=${id}`);
      const {
        data: { detail },
      } = (await response.json()) as {
        data: { detail: { current: { id: string } } };
      };
      const mutation = await page.request.patch('/api/profile', {
        headers: { 'x-jobhunter-csrf': token, origin: new URL(page.url()).origin },
        data: {
          kind: 'set',
          profileId: id,
          expectedVersionId: detail.current.id,
          pointer: '/targetRoles',
          value: targetRoles,
        },
      });
      expect(mutation.ok()).toBe(true);
    };

    try {
      // 1. 前置条件针对所有画像，不能依赖夹具只有一个有效意向。
      for (const profile of profiles) {
        const response = await page.request.get(`/api/profile?profile=${profile.id}`);
        const {
          data: { detail },
        } = (await response.json()) as {
          data: { detail: { current: { effective: { targetRoles: string[] } } } };
        };
        // 已无意向的资料无需写入新版本，避免使其他流程的候选基线失效。
        if (detail.current.effective.targetRoles.length === 0) continue;
        originals.push({ id: profile.id, targetRoles: detail.current.effective.targetRoles });
        await setRoles(profile.id, []);
      }
      // 2. 缺少意向时保留完整的提示、跳转与禁用行为断言。
      await page.goto('/sources');
      await expect(page.getByRole('heading', { name: '确认目标岗位后再同步' })).toBeVisible();
      await expect(page.getByRole('link', { name: '去确认目标岗位' })).toHaveAttribute(
        'href',
        '/my?tab=profile#resume-intention',
      );
      await expect(page.getByRole('button', { name: '全部同步 全部官网来源' })).toBeDisabled();
      await expect(page.getByRole('button', { name: /^立即同步 / }).first()).toBeDisabled();
    } finally {
      // 3. 断言失败也恢复画像，避免污染后续流程。
      for (const original of originals) await setRoles(original.id, original.targetRoles);
    }
  });

  test('keeps category select and independent intended roles with placeholder only', async ({
    page,
  }) => {
    await page.goto('/profile');
    await expect(page.locator('select:not([aria-hidden="true"])')).toHaveCount(0);
    // 1、类别下拉框保持原值；旧资料的新增意向为空，只在框内显示指定提示。
    const editor = page.locator('[data-resume-editor]');
    await expect(editor.locator('[data-authored-select-trigger]')).toHaveCount(6);
    const category = page.getByRole('combobox', { name: '职位类别', exact: true });
    // 只检查可见选中标签，不把用于定宽的隐藏选项文本算进展示内容。
    await expect(category.locator(':scope > span').first()).toHaveText('研发 / 不限');
    const intendedRoles = page.getByRole('textbox', { name: '意向岗位', exact: true });
    const placeholder = '填写具体职位名称，多个岗位用逗号分隔';
    await expect(intendedRoles).toHaveValue('');
    await expect(intendedRoles).toHaveAttribute('placeholder', placeholder);
    await expect(intendedRoles).toHaveJSProperty('name', 'intendedRoles');
    await expect(page.getByText(placeholder, { exact: false })).toHaveCount(0);
    expect(await intendedRoles.evaluate((input) => input.matches(':placeholder-shown'))).toBe(true);
    await intendedRoles.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: test.info().outputPath('profile-intentions-desktop.png'),
      animations: 'disabled',
    });

    // 2、两级列表共用触发框宽度，键盘修改类别不覆盖意向；填值后占位提示消失。
    const triggerBox = await category.boundingBox();
    await category.focus();
    await page.keyboard.press('ArrowDown');
    const listbox = page.getByRole('listbox', { name: '职位类别', exact: true });
    await expect(listbox).toBeVisible();
    const popupBox = await listbox.boundingBox();
    const directions = page.getByRole('listbox', { name: '职位类别：研发' });
    await expect(directions.getByRole('option', { name: '不限' })).toBeFocused();
    const childBox = await directions.boundingBox();
    if (!triggerBox || !popupBox || !childBox) throw new Error('职位类别两级面板应同时可见');
    expect(popupBox.x).toBeCloseTo(triggerBox.x, 0);
    expect(childBox.x + childBox.width).toBeCloseTo(triggerBox.x + triggerBox.width, 0);
    await page.screenshot({
      path: test.info().outputPath('profile-category-open.png'),
      animations: 'disabled',
    });
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('option', { name: '研发', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('option', { name: '请选择职位大类', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('option', { name: '产品', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    const product = page.getByRole('listbox', { name: '职位类别：产品' });
    await expect(product.getByRole('option', { name: '不限' })).toBeFocused();
    await expect(page.locator('input[name="jobCategory"]')).toHaveValue('研发/');
    await page.keyboard.press('Enter');
    const selectedCategory = '产品';
    await expect(page.locator('input[name="jobCategory"]')).toHaveValue(`${selectedCategory}/`);
    await expect(intendedRoles).toHaveValue('');
    await intendedRoles.fill('大模型算法工程师，Agent 开发工程师');
    await expect(intendedRoles).toHaveValue('大模型算法工程师，Agent 开发工程师');
    expect(await intendedRoles.evaluate((input) => input.matches(':placeholder-shown'))).toBe(
      false,
    );
    await expect(page.locator('input[name="jobCategory"]')).toHaveValue(`${selectedCategory}/`);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(intendedRoles).toBeVisible();
    await intendedRoles.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: test.info().outputPath('profile-intentions-mobile.png'),
      animations: 'disabled',
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );

    const remoteAccepted = page.getByRole('combobox', { name: '接受远程' });
    await expect(remoteAccepted).toHaveCount(1);
    await remoteAccepted.click();
    await page.getByRole('option', { name: '接受', exact: true }).click();
    await expect(remoteAccepted).toHaveText(/接受/);
    await expect(page.locator('input[name="remoteAccepted"]')).toHaveValue('true');

    const managementExperience = page.getByRole('combobox', { name: '管理经验' });
    await managementExperience.click();
    await page.getByRole('option', { name: '有', exact: true }).click();
    await expect(page.locator('input[name="managementExperience"]')).toHaveValue('true');

    // 3、保存前拦截测试请求，核对类别和具体意向独立提交，不改写共享夹具。
    let submitted: { targetRoles: string[]; intendedRoles: string[] } | null = null;
    await page.route('**/api/profile', async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue();
      const payload = route.request().postDataJSON() as {
        profile: { targetRoles: string[]; intendedRoles: string[] };
      };
      submitted = {
        targetRoles: payload.profile.targetRoles,
        intendedRoles: payload.profile.intendedRoles,
      };
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    await page.getByRole('button', { name: '保存简历' }).click();
    await expect
      .poll(() => submitted)
      .toEqual({
        targetRoles: [selectedCategory],
        intendedRoles: ['大模型算法工程师', 'Agent 开发工程师'],
      });
  });
});
