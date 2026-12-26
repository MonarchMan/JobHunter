import { expect, test } from '@playwright/test';
import { z } from 'zod';

test('邮件 AI 与每邮箱同步计划通过统一保存生效', async ({ page }) => {
  await page.goto('/settings#settings-mailbox');
  const ai = page.getByRole('switch', { name: '邮件分析' });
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

test('两种清理预览在本次请求返回汇总和确认令牌，不需要任务编号', async ({ request, baseURL }) => {
  if (!baseURL) throw new Error('Missing fixture URL');
  const csrf = z
    .object({ data: z.object({ token: z.string() }) })
    .parse(await (await request.get('/api/csrf')).json());
  const headers = { origin: baseURL, 'x-jobhunter-csrf': csrf.data.token };
  const policy = { sourceDetailsDays: 30, observationsDays: 90, failedAgentRunsDays: 30 };
  for (const data of [
    { action: 'cleanupPreview', policy },
    { action: 'preview', days: 42 },
  ]) {
    const response = await request.post('/api/settings/runtime', { headers, data });
    expect(response.status(), await response.text()).toBe(200);
    expect(response.headers()['cache-control']).toContain('no-store');
    const result = z
      .object({ data: z.record(z.string(), z.unknown()) })
      .parse(await response.json()).data;
    expect(result).not.toHaveProperty('taskId');
    expect(result).not.toHaveProperty('candidates');
    expect(result.confirmationToken).toBeTruthy();
    if (data.action === 'cleanupPreview')
      expect(result).toMatchObject({ kind: 'cleanup', counts: {} });
    else expect(result).toMatchObject({ policy: { retentionDays: 42 }, deleted: 0 });
  }
});

test('系统清理预览不轮询，确认清理和备份仍由后台执行', async ({ page }) => {
  const tasks = {
    confirm: '018f0000-0000-7000-8000-000000000902',
    backup: '018f0000-0000-7000-8000-000000000903',
  };
  const commands: string[] = [];
  const polls: (string | null)[] = [];
  const previewError = '无法读取清理范围，请稍后重试。';
  let rejectPreview = true;
  await page.route('**/api/settings/runtime', async (route) => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    const payload = request.postDataJSON() as { action: string; confirmationToken?: string };
    if (payload.action === 'cleanupPreview' && rejectPreview) {
      rejectPreview = false;
      await route.fulfill({ status: 500, json: { error: { message: previewError } } });
      return;
    }
    commands.push(payload.action);
    if (payload.action === 'cleanupPreview') {
      return route.fulfill({
        json: {
          data: {
            kind: 'cleanup',
            counts: { source_detail: 1, observation: 2, agent_run: 3, orphan_file: 4 },
            bytes: 1048576,
            warnings: [],
            plannedAt: 1,
            expiresAt: 2,
            confirmationToken: 'token',
          },
        },
      });
    }
    if (payload.action === 'cleanupConfirm') expect(payload.confirmationToken).toBe('token');
    const taskId = payload.action === 'cleanupConfirm' ? tasks.confirm : tasks.backup;
    await route.fulfill({ status: 202, json: { data: { taskId } } });
  });
  await page.route('**/api/settings/runtime?task=*', async (route) => {
    const id = new URL(route.request().url()).searchParams.get('task');
    polls.push(id);
    const result =
      id === tasks.confirm
        ? { deleted: 10, bytes: 1048576 }
        : { createdAt: '2026-12-21T08:00:00.000Z', directory: 'C:/fixture-backup' };
    await route.fulfill({ json: { data: { status: 'succeeded', result } } });
  });
  await page.setViewportSize({ width: 1280, height: 1400 });
  await page.goto('/settings#settings-runtime');
  const nav = page.getByRole('navigation', { name: '设置分区' });
  const maintenanceLink = nav.getByRole('link', { name: '数据管理' });
  const panel = page.locator('#settings-maintenance');
  const preview = panel.getByRole('button', { name: '预览系统清理' });
  const notices = page.getByRole('region', { name: '通知' });
  await expect(nav.getByRole('link', { name: '运行设置' })).toHaveAttribute(
    'aria-current',
    'location',
  );
  await expect(preview).toBeVisible();
  await maintenanceLink.click();
  await expect(maintenanceLink).toHaveAttribute('aria-current', 'location');
  await expect
    .poll(() =>
      panel.evaluate((section) =>
        Math.abs(
          section.getBoundingClientRect().top -
            Number.parseFloat(getComputedStyle(section).scrollMarginTop),
        ),
      ),
    )
    .toBeLessThan(2);
  await preview.click();
  await expect(notices.getByRole('alert')).toContainText(previewError);
  await expect(panel).not.toContainText(previewError);
  await expect(maintenanceLink).toHaveAttribute('aria-current', 'location');
  await preview.click();
  await expect(page.getByRole('button', { name: '确认清理 10 项' })).toBeVisible();
  expect(polls).toEqual([]);
  await page.getByRole('button', { name: '确认清理 10 项' }).click();
  await expect(notices.getByText('系统数据清理完成，共删除 10 项。')).toBeVisible();
  await page.getByRole('button', { name: '立即备份' }).click();
  await expect(page.getByText('备份列表（1）')).toBeVisible();
  await page.getByText('备份列表（1）').click();
  await page.getByRole('button', { name: '恢复', exact: true }).click();
  await expect(page.locator('code').filter({ hasText: 'backup restore' })).toContainText(
    'C:/fixture-backup',
  );
  expect(commands).toEqual(['cleanupPreview', 'cleanupConfirm', 'create']);
  expect(polls).toEqual([tasks.confirm, tasks.backup]);
});
