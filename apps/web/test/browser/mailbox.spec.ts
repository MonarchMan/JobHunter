import { expect, test, type Locator, type Page } from '@playwright/test';
import type { WebDiagnostics, WebTask } from '@jobhunter/recruitment/contracts/web';
import { saveSettingsButton, saveSettingsPatch } from './settings-actions.js';
import { writeHeaders } from './request-headers.js';

const settings = '/settings#settings-mailbox';
const mailboxPath = '/api/mailboxes/browser-fixture-qq';
const address = 'fixture@qq.com';
/** 将编辑和启停操作限定在夹具中已有的连接。 */
const fixtureMailbox = (page: Page): Locator =>
  page.getByRole('article').filter({ hasText: address });

/** 仅模拟新连接，不覆盖后续用例的真实夹具邮箱。 */
const added = {
  mailboxKey: 'fixture-new',
  providerKey: 'imap',
  displayAddress: 'test@qq.com',
  maskedAddress: 't***@qq.com',
  folders: ['INBOX'],
  initialLookbackDays: 30,
  syncFrequency: 'daily',
  syncTime: '03:00',
  enabled: true,
  syncStatus: 'not_synced',
};

/** 从统一添加菜单选择邮箱类型。 */
async function chooseProvider(page: Page, name: RegExp): Promise<void> {
  await page.getByRole('button', { name: '添加邮箱连接' }).click();
  await page.getByRole('menuitem', { name }).click();
}

test('Gmail 导入个人客户端配置，微软直接授权，独立弹窗回传结果不丢草稿', async ({
  page,
  context,
}) => {
  await page.goto(settings);
  await page.getByLabel('记住筛选条件').click();
  // 真实校验上传的客户端配置，仅模拟站外授权与回传后的邮箱列表。
  await context.route(/^https:\/\/(accounts\.google\.com|auth\.example\.test)\//, (route) =>
    route.fulfill({ contentType: 'text/html', body: '授权' }),
  );
  const gmail = { ...added, providerKey: 'gmail', displayAddress: 'test@gmail.com' };
  await page.route('**/api/mailboxes', (route) =>
    route.fulfill({ json: { data: { mailboxes: [gmail] } } }),
  );
  await page.route('**/api/mailboxes/fixture-new/folders', (route) =>
    route.fulfill({
      json: {
        data: {
          folders: [
            { id: 'INBOX', displayName: '收件箱' },
            { id: 'Label_42', displayName: '面试邀请' },
          ],
        },
      },
    }),
  );
  const microsoft = 'https://auth.example.test/microsoft-graph';
  await page.route('**/api/mailboxes/oauth/microsoft-graph/start', (route) =>
    route.fulfill({ json: { data: { authorizationUrl: microsoft } } }),
  );

  await chooseProvider(page, /Gmail/);
  const setup = page.getByRole('alertdialog', { name: '配置 Gmail' });
  await expect(
    setup.locator('a[href="https://console.cloud.google.com/auth/overview/personal"]'),
  ).toBeVisible();
  const callback = new URL('/api/mailboxes/oauth/gmail/callback', page.url()).href;
  await expect(setup).toContainText(callback);
  const clientId = '123-demo.apps.googleusercontent.com';
  const web = {
    client_id: clientId,
    client_secret: 'fixture-only-secret',
    redirect_uris: [callback, callback.replace('127.0.0.1', 'localhost')],
  };
  await setup.getByLabel('Google 客户端 JSON').setInputFiles({
    name: 'client.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ web })),
  });
  for (const [provider, result, expected] of [
    ['gmail', 'mailboxConnected=gmail', gmail.displayAddress],
    ['microsoft', 'mailboxError=authorization_cancelled', '邮箱授权已取消。'],
  ] as const) {
    const opened = context.waitForEvent('page');
    if (provider === 'gmail') await setup.getByRole('button', { name: '导入并授权' }).click();
    else await chooseProvider(page, /Microsoft 365/);
    const popup = await opened;
    await popup.waitForURL(
      provider === 'gmail' ? /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/ : microsoft,
    );
    if (provider === 'gmail')
      expect(new URL(popup.url()).searchParams.get('client_id')).toBe(clientId);
    expect(await popup.evaluate(() => window.opener === null)).toBe(true);
    const closed = popup.waitForEvent('close');
    await popup.goto('/settings?' + result, { waitUntil: 'commit' });
    await closed;
    await expect(page.getByText(expected, { exact: true })).toBeVisible();
    await expect(saveSettingsButton(page)).toBeEnabled();
    if (provider === 'gmail') {
      await page.getByRole('combobox', { name: '文件夹' }).click();
      await expect(page.getByRole('option', { name: '面试邀请' })).toBeVisible();
      await page.keyboard.press('Escape');
    }
  }
});

test('窄屏同时添加 IMAP 与保存模型，密钥仅发往对应接口且保存后清空', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(settings);
  const key = page.getByLabel('API 密钥');
  const password = page.getByLabel('QQ 邮箱授权码');
  await chooseProvider(page, /IMAP 邮箱/);
  await page.getByLabel('完整邮箱地址').fill(added.displayAddress);
  await password.fill('fixture-mail-password');
  await expect(password).toHaveAttribute('type', 'password');
  await key.fill('fixture-model-key');
  await page.route('**/api/mailboxes', (route) => route.fulfill({ json: { data: added } }));
  await page.route('**/api/mailboxes/fixture-new/folders', (route) =>
    route.fulfill({ json: { data: { folders: [{ id: 'INBOX', displayName: '收件箱' }] } } }),
  );
  await page.route('**/api/settings/runtime', (route) =>
    route.fulfill({
      json: { data: { model: 'fixture', baseUrl: 'https://example.test', hasKey: true } },
    }),
  );
  const [mail, model] = await Promise.all([
    page.waitForRequest('**/api/mailboxes'),
    page.waitForRequest('**/api/settings/runtime'),
    saveSettingsButton(page).click(),
  ]);
  expect(mail.postDataJSON()).toMatchObject({
    password: 'fixture-mail-password',
    folders: ['INBOX'],
  });
  expect(mail.postData()).not.toContain('fixture-model-key');
  expect(model.postDataJSON()).toMatchObject({ group: 'model', apiKey: 'fixture-model-key' });
  expect(model.postData()).not.toContain('fixture-mail-password');
  await expect(page.getByText(added.displayAddress, { exact: true })).toBeVisible();
  await expect(key).toHaveValue('');
  await chooseProvider(page, /IMAP 邮箱/);
  await expect(password).toHaveValue('');
});

test('目录获取失败仍保留收件箱和草稿，重试后按标识选择多个文件夹', async ({ page }) => {
  const endpoint = mailboxPath + '/folders';
  expect((await page.request.post(endpoint)).status()).toBe(403);
  const headers = await writeHeaders(page.request);
  expect((await page.request.post('/api/mailboxes/missing/folders', { headers })).status()).toBe(
    404,
  );
  await page.route('**' + endpoint, (route) => route.fulfill({ status: 503, json: {} }), {
    times: 1,
  });
  await page.goto(settings);
  const card = fixtureMailbox(page);
  const folders = card.getByRole('combobox', { name: '文件夹' });
  await card.getByRole('button', { name: /编辑邮箱连接/ }).click();
  const retry = card.getByRole('button', { name: '重新获取文件夹' });
  await expect(retry).toBeVisible();
  await expect(folders).toBeDisabled();
  await expect(folders).toHaveText('收件箱');
  const days = card.getByLabel('初次回溯天数', { exact: true });
  await days.fill('60');
  const listed = page.waitForResponse('**' + endpoint);
  await retry.click();
  const directory = await listed;
  expect(directory.headers()['cache-control']).toContain('no-store');
  expect(directory.request().method()).toBe('POST');
  expect(directory.request().postData()).toBeNull();
  await expect(days).toHaveValue('60');
  await folders.click();
  const inbox = card.getByRole('option', { name: '收件箱' });
  await expect(inbox).toBeDisabled();
  await card.getByRole('option', { name: '求职' }).click();
  await card.getByRole('option', { name: '笔试,面试' }).click();
  await inbox.click();
  await page.keyboard.press('Escape');
  // 含逗号的文件夹也应提交完整 ID，模拟成功响应避免覆盖共享连接的目录。
  await page.route('**' + mailboxPath, (route) =>
    route.fulfill({
      json: {
        data: {
          ...added,
          ...(route.request().postDataJSON() as object),
          mailboxKey: 'browser-fixture-qq',
          displayAddress: address,
        },
      },
    }),
  );
  const response = await saveSettingsPatch(page, mailboxPath);
  expect(response.request().postDataJSON()).toMatchObject({
    folders: ['Jobs', 'Jobs/笔试,面试'],
    initialLookbackDays: 60,
  });
  await expect(folders).toHaveCount(0);
  await card.getByRole('button', { name: /编辑邮箱连接/ }).click();
  await expect(folders).toHaveAttribute('title', '求职、笔试,面试');
});

test('邮箱授权码按需读取，编辑与保存后隐藏，邮件分析与同步计划可重载', async ({ page }) => {
  const snapshot = await page.request.get('/api/mailboxes');
  expect(snapshot.headers()['cache-control']).toContain('no-store');
  expect(await snapshot.text()).not.toContain('fixture-authorization-code');
  await page.goto(settings);
  const card = fixtureMailbox(page);
  const credential = card.getByLabel('已保存授权码 ' + address, { exact: true });
  await expect(credential).toHaveAttribute('type', 'password');
  const reading = page.waitForResponse('**' + mailboxPath + '/credential');
  await card.getByRole('button', { name: /显示已保存授权码/ }).click();
  expect((await reading).headers()['cache-control']).toContain('no-store');
  await expect(credential).toHaveValue('fixture-authorization-code');
  await card.getByRole('button', { name: /编辑邮箱连接/ }).click();
  await expect(credential).toHaveValue(/^•+$/);
  await expect(card.getByRole('combobox', { name: '文件夹' })).toBeEnabled();
  await card.getByRole('textbox', { name: '同步时间', exact: true }).fill('08:15');
  await card.getByRole('combobox', { name: '同步频率' }).click();
  await page.getByRole('option', { name: '每周', exact: true }).click();
  await page.getByRole('option', { name: '周一', exact: true }).click();
  const ai = page.getByRole('switch', { name: '邮件分析' });
  await ai.check();
  await saveSettingsPatch(page, mailboxPath);
  await expect(card.getByText('每周一 08:15 同步')).toBeVisible();
  await expect(page.getByRole('button', { name: '快捷保存设置' })).toHaveCount(0);
  await page.reload();
  await expect(ai).toBeChecked();
  await expect(card.getByText('每周一 08:15 同步')).toBeVisible();
});

test('邮箱启停立即反馈，保存期间防止重复操作，失败时恢复原状态', async ({ page }) => {
  await page.goto(settings);
  const mailbox = fixtureMailbox(page);
  const pause = mailbox.getByRole('button', { name: /暂停邮箱同步/ });
  const resume = mailbox.getByRole('button', { name: /启用邮箱同步/ });
  const release = Promise.withResolvers<undefined>();
  await page.route('**/api/mailboxes/browser-fixture-qq', async (route) => {
    expect(route.request().postDataJSON()).toEqual({ enabled: false });
    await release.promise;
    await route.fulfill({ status: 400, json: { error: { message: '暂停同步失败。' } } });
  });
  try {
    await pause.click();
    await expect(resume).toBeDisabled();
    await expect(resume).toHaveAttribute('aria-busy', 'true');
    await expect(mailbox.getByText('已暂停同步')).toBeVisible();
  } finally {
    release.resolve(undefined);
  }
  await expect(page.getByText('暂停同步失败。')).toBeVisible();
  await expect(pause).toBeEnabled();
  await expect(mailbox.getByText('已暂停同步')).toBeHidden();
});

test('删除邮箱失败时在弹窗中提示，保留原连接并允许手动重试', async ({ page }) => {
  let attempts = 0;
  await page.route('**/api/mailboxes/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204 });
    expect(route.request().method()).toBe('DELETE');
    attempts += 1;
    if (attempts === 1) {
      return route.fulfill({ status: 503, json: { error: { message: '邮箱配置暂时不可用。' } } });
    }
    return route.fulfill({ json: { data: { disconnected: true } } });
  });
  await page.goto(settings);
  const mailbox = fixtureMailbox(page);
  await mailbox.getByRole('button', { name: /删除邮箱连接/ }).click();
  const dialog = page.getByRole('alertdialog', { name: '删除邮箱连接' });
  const confirm = dialog.getByRole('button', { name: '删除连接' });
  await confirm.click();
  await expect(dialog.getByRole('alert')).toHaveText('邮箱配置暂时不可用。');
  await expect(dialog.getByRole('button', { name: '取消' })).toBeFocused();
  await expect(mailbox).toBeAttached();
  expect(attempts).toBe(1);
  await confirm.click();
  await expect(dialog).toBeHidden();
  await expect(mailbox).toHaveCount(0);
  await expect(page.getByRole('button', { name: '添加邮箱连接' })).toBeFocused();
  expect(attempts).toBe(2);
});

const listPath = '/tasks?range=all&type=mail';
const id = '018f0000-0000-7000-8000-00000000070d';
const detailPath = `/api/tasks/${id}`;
/** 邮箱同步任务只公开展示用地址，凭据引用和任务原始参数必须留在服务端。 */
function expectMailboxTask(task: WebTask | undefined): void {
  expect(task).toMatchObject({ id, taskType: 'mailbox.sync@v1', mailboxAddress: address });
  expect(JSON.stringify(task)).not.toMatch(
    /payload|private_state|mailboxKey|credentialRef|fixture-authorization-code/u,
  );
}

test('邮箱同步列表只显示任务名，详情显示地址，接口不缓存或泄露凭据', async ({ page }) => {
  const response = await page.request.get(`/api${listPath}`);
  await expect(response).toBeOK();
  expect(response.headers()['cache-control']).toContain('no-store');
  const { data } = (await response.json()) as { data: WebDiagnostics };
  expectMailboxTask(data.tasks.find((task) => task.id === id));

  await page.goto(listPath);
  await page.getByRole('button', { name: '暂停自动刷新' }).click();
  const table = page.getByRole('table', { name: '后台任务列表' });
  const task = table.getByRole('cell', { name: '邮箱同步', exact: true });
  await expect(task).toHaveText('邮箱同步');

  const [detail] = await Promise.all([
    page.waitForResponse((result) => new URL(result.url()).pathname === detailPath),
    task.getByRole('button', { name: '邮箱同步', exact: true }).click(),
  ]);
  expect(detail.headers()['cache-control']).toContain('no-store');
  expectMailboxTask(((await detail.json()) as { data: WebTask }).data);
  const dialog = page.getByRole('dialog', { name: '任务详情' });
  await expect(dialog.getByText('邮箱', { exact: true })).toBeVisible();
  await expect(dialog.getByText(address, { exact: true })).toBeVisible();
});
