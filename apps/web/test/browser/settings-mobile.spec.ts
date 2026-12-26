import { expect, test } from '@playwright/test';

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
  await page.goto('/settings#settings-mailbox');
  const mailbox = page.getByRole('article').filter({ hasText: 'f***@qq.com' });
  await mailbox.getByRole('button', { name: /删除邮箱连接/ }).click();
  const dialog = page.getByRole('alertdialog', { name: '删除邮箱连接' });
  const confirm = dialog.getByRole('button', { name: '删除连接' });
  await confirm.click();
  await expect(dialog.getByRole('alert')).toHaveText('邮箱配置暂时不可用。');
  await expect(dialog.getByRole('button', { name: '取消' })).toBeFocused();
  await expect(page.locator('article').filter({ hasText: 'f***@qq.com' })).toBeAttached();
  expect(attempts).toBe(1);
  await confirm.click();
  await expect(dialog).toBeHidden();
  await expect(mailbox).toHaveCount(0);
  await expect(page.getByRole('button', { name: '添加邮箱连接' })).toBeFocused();
  expect(attempts).toBe(2);
});

test('手机横屏选择时间时，时分两列均有足够的滚动空间', async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await page.goto('/settings');
  const trigger = page.getByRole('button', { name: '选择执行时间' });
  await trigger.evaluate((element) => {
    element.scrollIntoView({ block: 'center' });
  });
  await trigger.press('Enter');
  const panel = page.getByRole('dialog', { name: '选择执行时间' });
  await expect(panel).toBeInViewport({ ratio: 1 });
  for (const name of ['小时', '分钟']) {
    const column = panel.getByRole('group', { name });
    expect(await column.evaluate((element) => element.clientHeight)).toBeGreaterThanOrEqual(64);
    await expect(column.getByRole('button', { pressed: true })).toBeInViewport({ ratio: 1 });
  }
  await page.keyboard.press('Escape');
  await expect(page.getByRole('textbox', { name: '执行时间' })).toBeFocused();
});

for (const width of [320, 375]) {
  const height = width === 320 ? 568 : 667;
  test(`邮箱菜单和表单接续键盘焦点，切换类型后仅保留相应说明（${String(width)}px）`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const requests: string[] = [];
    await page.route('**/api/mailboxes**', async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204 });
      requests.push(route.request().method());
      await route.abort();
    });
    await page.goto('/settings#settings-mailbox');
    const add = page.getByRole('button', { name: '添加邮箱连接' });
    const menu = page.getByRole('menu', { name: '选择邮箱类型' });
    const imap = menu.getByRole('menuitem', { name: /IMAP 邮箱/ });
    const mailbox = page.getByRole('article').filter({ hasText: 'f***@qq.com' });
    // 1、按键进入菜单和返回，点击重开时不能把末项压在底部导航下。
    await add.press('ArrowDown');
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(imap).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(add).toBeFocused();
    await expect(menu).toBeHidden();
    await add.click();
    await expect(imap).toBeInViewport({ ratio: 1 });
    const bottomNav = page.getByRole('navigation', { name: '主导航' });
    const bar = await bottomNav.boundingBox();
    if (!bar) throw new Error('底部导航未显示');
    await expect
      .poll(() => imap.evaluate((item) => item.getBoundingClientRect().bottom))
      .toBeLessThanOrEqual(bar.y);
    await imap.click();
    const type = page.getByRole('combobox', { name: '邮箱类型' });
    await expect(type).toBeFocused();
    await expect(type).toBeInViewport({ ratio: 1 });
    const help = page.getByText(/QQ 邮箱请先/);
    await expect(help).toBeVisible();
    await type.click();
    await page.getByRole('option', { name: '其他 IMAP 邮箱' }).click();
    await expect(help).toBeHidden();
    await expect(page.getByLabel('IMAP 主机')).toBeVisible();
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width);
    await page.getByRole('button', { name: '取消', exact: true }).click();
    await expect(add).toBeFocused();

    // 2、下拉框、时间面板的 Escape 只关闭自身；撤销编辑回到原邮箱。
    const edit = mailbox.getByRole('button', { name: /编辑邮箱连接/ });
    await edit.click();
    await expect(mailbox.getByRole('form', { name: /编辑邮箱连接/ })).toBeFocused();
    const frequency = mailbox.getByRole('combobox', { name: '同步频率' });
    await frequency.click();
    await page.getByRole('option', { name: '每周', exact: true }).click();
    await expect(page.getByRole('option', { name: '周日', exact: true })).toBeVisible();
    const back = page.getByRole('option', { name: '返回同步频率', exact: true });
    await expect(back).toBeInViewport({ ratio: 1 });
    await expect
      .poll(() => back.locator('span').evaluate((label) => label.scrollWidth <= label.clientWidth))
      .toBe(true);
    await page.keyboard.press('Escape');
    await expect(frequency).toBeFocused();
    await expect(frequency).toHaveText('每天');
    await mailbox.getByRole('button', { name: '选择同步时间' }).click();
    const timePanel = mailbox.getByRole('dialog', { name: '选择同步时间' });
    await expect(timePanel).toBeVisible();
    await expect
      .poll(() => timePanel.evaluate((panel) => panel.getBoundingClientRect().bottom))
      .toBeLessThanOrEqual(bar.y);
    await page.keyboard.press('Escape');
    await expect(mailbox.getByRole('textbox', { name: '同步时间' })).toBeFocused();
    await mailbox.getByLabel('文件夹（逗号分隔）').fill('INBOX,Jobs');
    await mailbox.getByRole('button', { name: '取消' }).click();
    await expect(edit).toBeFocused();
    await page.getByText('配置文件位置').click();
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width);
    expect(requests).toEqual([]);
  });

  test(`取消删除邮箱保留草稿，确认只提交一次（${String(width)}px）`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const release = Promise.withResolvers<undefined>();
    const requests: string[] = [];
    // 1、全部邮箱请求都由本用例处理，不能删除夹具里的连接。
    await page.route('**/api/mailboxes**', async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204 });
      requests.push(request.method());
      expect(request.url()).toMatch(/\/api\/mailboxes\/browser-fixture-qq$/);
      expect(request.headers()['x-jobhunter-csrf']).toBeTruthy();
      await release.promise;
      return route.fulfill({ json: { data: { disconnected: true } } });
    });
    await page.goto('/settings#settings-mailbox');
    const mailbox = page.getByRole('article').filter({ hasText: 'f***@qq.com' });
    const remove = mailbox.getByRole('button', { name: /删除邮箱连接/ });
    const dialog = page.getByRole('alertdialog', { name: '删除邮箱连接' });
    const cancel = dialog.getByRole('button', { name: '取消' });
    const close = dialog.getByRole('button', { name: '关闭' });
    await mailbox.getByRole('button', { name: /编辑邮箱连接/ }).click();
    const folders = mailbox.getByLabel('文件夹（逗号分隔）');
    await folders.fill('INBOX,Jobs');
    await remove.click();
    await expect(dialog).toBeInViewport({ ratio: 1 });
    await expect(dialog).toHaveAccessibleDescription(
      /f\*\*\*@qq\.com.*本机凭据.*申请记录和时间线会保留/,
    );
    await expect(cancel).toBeFocused();
    await expect(page.locator('html')).toHaveCSS('overflow', 'hidden');
    expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(remove).toBeFocused();
    await remove.press('Enter');
    await cancel.click();
    await expect(remove).toBeFocused();
    await remove.click();
    await close.click();
    await expect(remove).toBeFocused();
    await expect(folders).toHaveValue('INBOX,Jobs');
    expect(requests).toEqual([]);

    // 2、延迟服务端响应，双击与 Escape 都不能绕过提交锁。
    await remove.click();
    try {
      await dialog.getByRole('button', { name: '删除连接' }).dblclick();
      await expect.poll(() => requests).toEqual(['DELETE']);
      await expect(dialog.getByRole('button', { name: '正在删除…' })).toBeDisabled();
      await expect(cancel).toBeDisabled();
      await expect(close).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeVisible();
    } finally {
      release.resolve(undefined);
    }
    await expect(dialog).toBeHidden();
    await expect(mailbox).toHaveCount(0);
    await expect(page.getByRole('button', { name: '添加邮箱连接' })).toBeFocused();
    await expect(page.getByRole('button', { name: '保存设置', exact: true })).toBeDisabled();
    expect(requests).toEqual(['DELETE']);
  });

  test(`浏览器选择和备份恢复指引支持窄屏键盘返回（${String(width)}px）`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    // 只模拟创建备份及其轮询，恢复入口仅提供预检命令，不发起恢复。
    const actions: string[] = [];
    const directory = '/local/settings/fixture/' + 'a'.repeat(80);
    const backup = Promise.withResolvers<undefined>();
    await page.route('**/api/settings/runtime*', async (route) => {
      const request = route.request();
      if (request.method() === 'POST') {
        const { action } = request.postDataJSON() as { action: string };
        actions.push(action);
        return route.fulfill({ status: 202, json: { data: { taskId: 'backup' } } });
      }
      await backup.promise;
      const result = { createdAt: '2026-12-21T08:00:00.000Z', directory };
      return route.fulfill({ json: { data: { status: 'succeeded', result } } });
    });
    await page.goto('/settings#settings-runtime');
    const browser = page.getByRole('combobox', { name: '平台连接浏览器' });
    await browser.click();
    await expect(page.getByRole('listbox')).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(browser).toBeFocused();
    await page
      .getByRole('navigation', { name: '设置分区' })
      .getByRole('link', { name: '数据管理' })
      .click();
    await page.getByRole('button', { name: '立即备份' }).click();
    try {
      await expect(page.getByRole('status').filter({ hasText: '正在备份' })).toBeAttached();
      await expect(page.locator('button').filter({ hasText: '正在备份' })).toBeVisible();
    } finally {
      backup.resolve(undefined);
    }
    const summary = page.getByText('备份列表（1）');
    await summary.click();
    const restore = page.getByRole('button', { name: '恢复', exact: true });
    const guide = page.getByRole('status').filter({ hasText: 'backup restore' });
    await restore.click();
    await expect(guide).toBeFocused();
    await expect(guide).toContainText(directory);
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width);
    await page.keyboard.press('Escape');
    await expect(restore).toBeFocused();
    await restore.press('Enter');
    await guide.getByRole('button', { name: '收起' }).click();
    await expect(restore).toBeFocused();
    await restore.click();
    await summary.click();
    await expect(guide).toBeHidden();
    await summary.click();
    await expect(guide).toHaveCount(0);
    expect(actions).toEqual(['create']);
  });
}
