import { expect, test } from '@playwright/test';

test('统一保存先校验跨区输入，两个入口同步等待，重试只提交失败组', async ({ page }) => {
  // 独立夹具首次写入运行设置时需要现场编译 API。
  test.setTimeout(120_000);
  await page.goto('/settings');
  const shortcut = page.getByRole('button', { name: '快捷保存设置' });
  const save = page.getByRole('button', { name: '保存设置', exact: true });
  const workflow = page.getByLabel('记住筛选条件');
  const batches = page.getByLabel('每次采集批数');
  const worker = page.getByLabel('同时运行的网络任务上限');
  const nextLimit = (await worker.inputValue()) === '5' ? '6' : '5';
  const nextBatches = (await batches.inputValue()) === '9' ? '8' : '9';
  const notifications = page.getByRole('region', { name: '通知', exact: true });
  const changes: string[] = [];
  const release = Promise.withResolvers<undefined>();
  await page.route('**/api/settings', async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    changes.push('workflow');
    await release.promise;
    await route.continue();
  });
  await page.route('**/api/settings/runtime', async (route) => {
    const { group } = route.request().postDataJSON() as { group: string };
    changes.push(group);
    if (group === 'worker' && changes.filter((item) => item === 'worker').length === 1) {
      await route.fulfill({ status: 400, json: { error: { message: '并发设置暂时不可用。' } } });
    } else await route.continue();
  });

  // 1、无效输入在发送任何请求前获得焦点。
  await expect(save).toBeDisabled();
  await workflow.click();
  await batches.fill(nextBatches);
  await worker.fill('33');
  await shortcut.click();
  await expect(worker).toBeFocused();
  expect(changes).toEqual([]);
  await worker.fill(nextLimit);
  await shortcut.hover();
  await expect(page.getByRole('tooltip')).toHaveText('保存设置');
  try {
    await shortcut.click();
    await expect(save).toBeDisabled();
    await expect(save).toHaveText('保存中…');
    await expect(shortcut).toBeDisabled();
    await expect(shortcut).toHaveAttribute('aria-busy', 'true');
  } finally {
    release.resolve(undefined);
  }

  // 2、工作流与采集已写入，失败的并发设置保留原输入，修复后无需重复写入其他组。
  await expect(notifications).toContainText('部分设置已保存', { timeout: 45_000 });
  await expect(notifications).toContainText('并发设置暂时不可用');
  expect(changes).toEqual(['workflow', 'collection', 'worker']);
  await expect(worker).toHaveValue(nextLimit);
  await expect(shortcut).toBeEnabled();
  await save.click();
  await expect(shortcut).toHaveCount(0);
  await expect(save).toBeDisabled();
  expect(changes).toEqual(['workflow', 'collection', 'worker', 'worker']);
  await page.reload();
  await expect(batches).toHaveValue(nextBatches);
  await expect(worker).toHaveValue(nextLimit);
});

test('邮箱新增和编辑可撤销，空白新增表单不阻塞已有邮箱的修改', async ({ page }) => {
  await page.goto('/settings#settings-mailbox');
  const mailbox = page.getByRole('article').filter({ hasText: 'f***@qq.com' });
  const save = page.getByRole('button', { name: '保存设置', exact: true });
  const shortcut = page.getByRole('button', { name: '快捷保存设置' });
  const add = async (): Promise<void> => {
    await page.getByRole('button', { name: '添加邮箱连接' }).click();
    await page.getByRole('menuitem', { name: /IMAP 邮箱/ }).click();
  };
  await add();
  await expect(save).toBeDisabled();
  await page.getByLabel('完整邮箱地址').fill('test@example.com');
  await expect(shortcut).toBeVisible();
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await expect(shortcut).toHaveCount(0);
  await add();
  await expect(page.getByLabel('完整邮箱地址')).toHaveValue('');
  await mailbox.getByRole('button', { name: /编辑邮箱连接/ }).click();
  const folders = mailbox.getByLabel('文件夹（逗号分隔）');
  const original = await folders.inputValue();
  await folders.fill('INBOX,Jobs');
  await expect(shortcut).toBeVisible();
  await folders.fill(original);
  await expect(shortcut).toHaveCount(0);
  await folders.fill('INBOX,Jobs');
  await expect(page.getByRole('button', { name: /^保存(修改|邮箱)$/ })).toHaveCount(0);
  // 隔离夹具只检查提交地址和响应后的状态，不修改其他用例共用的邮箱。
  await page.route('**/api/mailboxes/browser-fixture-qq', async (route) => {
    const payload = route.request().postDataJSON() as { folders: string[] };
    expect(payload.folders).toEqual(['INBOX', 'Jobs']);
    await route.fulfill({
      json: {
        data: {
          ...payload,
          mailboxKey: 'browser-fixture-qq',
          providerKey: 'imap',
          maskedAddress: 'f***@qq.com',
          enabled: true,
          syncStatus: 'not_synced',
        },
      },
    });
  });
  await save.click();
  await expect(shortcut).toHaveCount(0);
  await expect(folders).toHaveCount(0);
  await expect(page.getByLabel('完整邮箱地址')).toHaveValue('');
});

test('离开设置页可以取消，分区跳转和改回原值后不再拦截', async ({ page }) => {
  await page.goto('/jobs');
  const nav = page.getByRole('navigation', { name: '主导航' });
  await nav.getByRole('link', { name: '设置', exact: true }).click();
  const preference = page.getByLabel('记住筛选条件');
  await preference.click();
  const dialogs: string[] = [];
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.type());
    void dialog.dismiss();
  });
  // 主动取消后不会产生新页面的 load 事件，直接验证浏览器后退请求和确认结果。
  await page.evaluate(() => {
    window.history.back();
  });
  await expect.poll(() => dialogs).toEqual(['confirm']);
  await expect(page).toHaveURL(/\/settings$/);
  await page.getByRole('link', { name: '运行设置' }).click();
  await expect(page).toHaveURL(/#settings-runtime$/);
  await nav.getByRole('link', { name: '职位', exact: true }).click();
  await expect(page).toHaveURL(/#settings-runtime$/);
  expect(dialogs).toEqual(['confirm', 'confirm']);
  await preference.click();
  await nav.getByRole('link', { name: '职位', exact: true }).click();
  await expect(page).toHaveURL(/\/jobs$/);
  expect(dialogs).toHaveLength(2);
});

test('窄屏底部统一保存邮箱与模型，凭据仅提交给对应接口并在成功后清空', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/settings');
  const save = page.getByRole('button', { name: '保存设置', exact: true });
  const key = page.getByLabel('API 密钥');
  const password = page.getByLabel('QQ 邮箱授权码');
  await page.getByRole('button', { name: '添加邮箱连接' }).click();
  await page.getByRole('menuitem', { name: /IMAP 邮箱/ }).click();
  await page.getByLabel('完整邮箱地址').fill('test@qq.com');
  await password.fill('fixture-mail-password');
  await key.fill('fixture-model-key');
  await expect(page.getByRole('button', { name: '快捷保存设置' })).toBeHidden();
  const payloads: unknown[] = [];
  // 不连接外部邮箱或覆盖夹具的模型凭据。
  await page.route('**/api/mailboxes', async (route) => {
    payloads.push(route.request().postDataJSON());
    await route.fulfill({
      json: {
        data: {
          mailboxKey: 'fixture-new',
          providerKey: 'imap',
          maskedAddress: 't***@qq.com',
          folders: ['INBOX'],
          initialLookbackDays: 30,
          enabled: true,
          syncStatus: 'not_synced',
        },
      },
    });
  });
  await page.route('**/api/settings/runtime', async (route) => {
    payloads.push(route.request().postDataJSON());
    await route.fulfill({
      json: { data: { model: 'fixture', baseUrl: 'https://example.test', hasKey: true } },
    });
  });
  await save.click();
  await expect(page.getByText('t***@qq.com')).toBeVisible();
  await expect(key).toHaveValue('');
  await expect(key).toHaveAttribute('placeholder', '已设置，留空保留');
  await expect(save).toBeDisabled();
  expect(payloads).toMatchObject([
    { password: 'fixture-mail-password' },
    { group: 'model', apiKey: 'fixture-model-key' },
  ]);
  expect(payloads[0]).not.toHaveProperty('apiKey');
  expect(payloads[1]).not.toHaveProperty('password');
  await page.getByRole('button', { name: '添加邮箱连接' }).click();
  await page.getByRole('menuitem', { name: /IMAP 邮箱/ }).click();
  await expect(password).toHaveValue('');
});
