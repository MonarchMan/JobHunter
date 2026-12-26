import { expect, test } from '@playwright/test';

test('平台职位清理通过统一保存启用、更新与停用', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/settings');
  const group = page.getByRole('group', { name: '平台职位保留' });
  const toggle = group.getByRole('switch', { name: '自动清理' });
  const days = group.getByRole('spinbutton', { name: '保留天数' });
  const preview = group.getByRole('button', { name: '预览清理范围' });
  const confirm = group.getByRole('button', { name: '确认启用自动清理' });
  const scope = group.getByText('可清理 1 个职位', { exact: false });
  const save = page.getByRole('button', { name: '保存设置', exact: true });
  const commands: { action: string; days?: number; token?: string }[] = [];
  const confirmationToken = '018f0000-0000-7000-8000-000000000705';
  const taskId = '018f0000-0000-7000-8000-000000000706';
  let retentionDays = 30;
  const polls: string[] = [];
  // 预览直接返回令牌，仅启用与停用需要等待后台执行结果。
  await page.route('**/api/settings/runtime', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const { action, days, token } = route.request().postDataJSON() as (typeof commands)[number];
    commands.push({
      action,
      ...(days === undefined ? {} : { days }),
      ...(token === undefined ? {} : { token }),
    });
    if (days !== undefined) retentionDays = days;
    if (action === 'preview') {
      return route.fulfill({
        json: {
          data: {
            enabled: false,
            policy: { retentionDays, intervalHours: 6 },
            eligible: 1,
            protected: 0,
            deleted: 0,
            confirmationToken,
          },
        },
      });
    }
    await route.fulfill({ status: 202, json: { data: { taskId } } });
  });
  await page.route(`**/api/settings/runtime?task=${taskId}`, async (route) => {
    const action = commands.at(-1)?.action;
    polls.push(action ?? '');
    await route.fulfill({
      json: {
        data: {
          status: 'succeeded',
          result: {
            enabled: action === 'enable',
            policy: { retentionDays, intervalHours: 6 },
            eligible: 1,
            protected: 0,
            deleted: 0,
          },
        },
      },
    });
  });

  // 1、打开开关只展开草稿，非法天数不会提交预览。
  await expect(toggle).not.toBeChecked();
  await expect(days).toBeHidden();
  await expect(preview).toBeHidden();
  await toggle.focus();
  await page.keyboard.press('Space');
  await expect(toggle).toBeChecked();
  await expect(days).toHaveValue('30');
  for (const invalid of ['0', '-1', '1.5']) {
    await days.fill(invalid);
    await preview.click();
    await expect(days).toBeFocused();
  }
  await save.click();
  await expect(days).toBeFocused();
  expect(commands).toEqual([]);

  // 2、手动预览只显示范围，改过的天数可直接保存。
  await days.fill('42');
  await preview.click();
  await expect(scope).toBeVisible();
  await expect(confirm).toBeHidden();
  expect(commands).toEqual([{ action: 'preview', days: 42 }]);
  expect(polls).toEqual([]);
  await days.fill('50');
  await expect(scope).toBeHidden();
  await save.click();
  await expect(toggle).toBeEnabled();
  await expect(save).toBeDisabled();
  await expect(days).toHaveValue('50');
  await expect(toggle).toBeChecked();
  expect(commands.slice(1)).toEqual([
    { action: 'preview', days: 50 },
    { action: 'enable', token: confirmationToken },
  ]);

  // 3、修改已启用的策略和停用也通过同一个保存入口。
  await days.fill('60');
  await save.click();
  await expect(toggle).toBeEnabled();
  await expect(save).toBeDisabled();
  await expect(days).toHaveValue('60');
  await toggle.uncheck();
  await expect(days).toBeHidden();
  await expect(preview).toBeHidden();
  expect(commands.slice(3)).toEqual([
    { action: 'preview', days: 60 },
    { action: 'enable', token: confirmationToken },
  ]);
  await save.click();
  await expect(toggle).toBeEnabled();
  await expect(save).toBeDisabled();
  await expect(toggle).not.toBeChecked();
  expect(commands.at(-1)).toEqual({ action: 'disable' });
  expect(polls).toEqual(['enable', 'enable', 'disable']);
  await toggle.check();
  await expect(days).toHaveValue('30');
});
