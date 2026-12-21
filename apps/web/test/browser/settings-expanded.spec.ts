import { expect, test } from '@playwright/test';

test('平台独立等待可保存并清空恢复默认', async ({ page }) => {
  await page.goto('/settings#settings-runtime');
  const group = page.getByRole('group', { name: '平台独立等待', exact: true });
  await group.getByText('按平台覆盖默认等待（秒）').click();
  const boss = group.getByLabel('BOSS 直聘');
  await boss.fill('1.25');
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/settings/runtime') && response.request().method() === 'PATCH',
  );
  await page.getByRole('button', { name: '保存设置', exact: true }).click();
  const response = await saved;
  expect(response.status(), await response.text()).toBe(200);
  await expect(page.getByRole('button', { name: '保存设置', exact: true })).toBeDisabled();
  await page.reload();
  await group.getByText('按平台覆盖默认等待（秒）').click();
  await expect(boss).toHaveValue('1.25');
  await boss.fill('');
  await page.getByRole('button', { name: '保存设置', exact: true }).click();
  await page.reload();
  await group.getByText('按平台覆盖默认等待（秒）').click();
  await expect(boss).toHaveValue('');
});

test('邮件 AI 与每邮箱同步计划通过统一保存生效', async ({ page }) => {
  await page.goto('/settings#settings-mailbox');
  const ai = page.getByRole('switch', { name: '使用 AI 分析招聘邮件' });
  await ai.check();
  await page.getByRole('button', { name: '保存设置', exact: true }).click();
  await expect(page.getByRole('button', { name: '保存设置', exact: true })).toBeDisabled();
  const mailbox = page.getByRole('article').filter({ hasText: 'f***@qq.com' });
  await mailbox.getByRole('button', { name: /编辑邮箱连接/ }).click();
  await mailbox.getByRole('textbox', { name: '同步时间', exact: true }).fill('08:15');
  await mailbox.getByRole('combobox', { name: '同步频率' }).click();
  await page.getByRole('option', { name: '每周一' }).click();
  const updated = page.waitForResponse(
    (response) =>
      response.url().includes('/api/mailboxes/browser-fixture-qq') &&
      response.request().method() === 'PATCH',
  );
  await page.getByRole('button', { name: '保存设置', exact: true }).click();
  const updateResponse = await updated;
  expect(updateResponse.status(), await updateResponse.text()).toBe(200);
  await expect(mailbox.getByText('每周一 08:15 同步')).toBeVisible();
  await page.reload();
  await expect(ai).toBeChecked();
  await expect(mailbox.getByText('每周一 08:15 同步')).toBeVisible();
});

test('系统清理预览确认与备份恢复指引复用维护任务结果', async ({ page }) => {
  const tasks = {
    preview: '018f0000-0000-7000-8000-000000000901',
    confirm: '018f0000-0000-7000-8000-000000000902',
    backup: '018f0000-0000-7000-8000-000000000903',
  };
  const commands: string[] = [];
  await page.route('**/api/settings/runtime', async (route) => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    const payload = request.postDataJSON() as { action: string };
    commands.push(payload.action);
    const taskId =
      payload.action === 'cleanupPreview'
        ? tasks.preview
        : payload.action === 'cleanupConfirm'
          ? tasks.confirm
          : tasks.backup;
    await route.fulfill({ status: 202, json: { data: { taskId } } });
  });
  await page.route('**/api/settings/runtime?task=*', async (route) => {
    const id = new URL(route.request().url()).searchParams.get('task');
    const result =
      id === tasks.preview
        ? {
            kind: 'cleanup',
            candidates: [],
            counts: { source_detail: 1, observation: 2, agent_run: 3, orphan_file: 4 },
            bytes: 1048576,
            warnings: [],
            plannedAt: 1,
            expiresAt: 2,
            confirmationToken: 'token',
          }
        : id === tasks.confirm
          ? { deleted: 10, bytes: 1048576 }
          : { createdAt: '2026-12-21T08:00:00.000Z', directory: 'C:/fixture-backup' };
    await route.fulfill({ json: { data: { status: 'succeeded', result } } });
  });
  await page.goto('/settings#settings-maintenance');
  await page.getByRole('button', { name: '预览系统清理' }).click();
  await expect(page.getByRole('button', { name: '确认清理 10 项' })).toBeVisible();
  await page.getByRole('button', { name: '确认清理 10 项' }).click();
  await expect(page.getByText('系统数据清理完成，共删除 10 项。')).toBeVisible();
  await page.getByRole('button', { name: '立即备份' }).click();
  await expect(page.getByText('备份列表（1）')).toBeVisible();
  await page.getByText('备份列表（1）').click();
  await page.getByRole('button', { name: '恢复', exact: true }).click();
  await expect(page.locator('code').filter({ hasText: 'backup restore' })).toContainText(
    'C:/fixture-backup',
  );
  expect(commands).toEqual(['cleanupPreview', 'cleanupConfirm', 'create']);
});
