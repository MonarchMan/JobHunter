import { expect, test } from '@playwright/test';
import { z } from 'zod';

test('邮件 AI 与每邮箱同步计划通过统一保存生效', async ({ page }) => {
  await page.goto('/settings#settings-mailbox');
  const ai = page.getByRole('switch', { name: '邮件分析' });
  const save = page.getByRole('button', { name: '保存设置', exact: true });
  await ai.check();
  await save.click();
  await expect(save).toBeDisabled();
  const mailbox = page.getByRole('article').filter({ hasText: 'f***@qq.com' });
  const frequency = mailbox.getByRole('combobox', { name: '同步频率' });
  // 先设周一，随后只改星期，最后切回每天，三次都保留同一个执行时间。
  for (const [option, label, weekday] of [
    ['周一', '每周一', 1],
    ['周日', '每周日', 0],
    ['每天', '每天', undefined],
  ] as const) {
    await mailbox.getByRole('button', { name: /编辑邮箱连接/ }).click();
    await expect(save).toBeDisabled();
    if (weekday === 1)
      await mailbox.getByRole('textbox', { name: '同步时间', exact: true }).fill('08:15');
    await frequency.click();
    if (weekday === 1) await page.getByRole('option', { name: '每周', exact: true }).click();
    await page.getByRole('option', { name: option, exact: true }).click();
    await expect(frequency).toHaveText(label);
    await expect(save).toBeEnabled();
    const updated = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/mailboxes/browser-fixture-qq') &&
        response.request().method() === 'PATCH',
    );
    await save.click();
    const updateResponse = await updated;
    expect(updateResponse.status(), await updateResponse.text()).toBe(200);
    expect(await updateResponse.json()).toMatchObject({
      data: {
        syncFrequency: weekday === undefined ? 'daily' : 'weekly',
        ...(weekday === undefined ? {} : { syncWeekday: weekday }),
        syncTime: '08:15',
      },
    });
    await expect(mailbox.getByText(`${label} 08:15 同步`)).toBeVisible();
    await page.reload();
    await expect(ai).toBeChecked();
    await expect(mailbox.getByText(`${label} 08:15 同步`)).toBeVisible();
  }
});

test('工作流同步频率仅改星期也可保存，窄屏重开后能返回每天', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/settings');
  const frequency = page.getByRole('combobox', { name: '同步频率', exact: true });
  const time = page.getByRole('textbox', { name: '执行时间', exact: true });
  const savedTime = await time.inputValue();
  const save = page.getByRole('button', { name: '保存设置', exact: true });
  await frequency.click();
  await page.getByRole('option', { name: '每周', exact: true }).click();
  await expect(save).toBeDisabled();
  await expect(page.getByRole('option', { name: /^周./ })).toHaveText([
    '周一',
    '周二',
    '周三',
    '周四',
    '周五',
    '周六',
    '周日',
  ]);
  for (const [option, label, weekday] of [
    ['周三', '每周三', 3],
    ['周日', '每周日', 0],
    ['每天', '每天', undefined],
  ] as const) {
    if (weekday === undefined)
      await page.getByRole('option', { name: '返回同步频率', exact: true }).click();
    await page.getByRole('option', { name: option, exact: true }).click();
    await expect(frequency).toHaveText(label);
    await expect(save).toBeEnabled();
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/settings') && response.request().method() === 'PATCH',
    );
    await save.click();
    const response = await saved;
    expect(response.ok(), await response.text()).toBe(true);
    expect(response.request().postDataJSON()).toMatchObject({
      sourceAutomationFrequency: weekday === undefined ? 'daily' : 'weekly',
      ...(weekday === undefined ? {} : { sourceAutomationWeekday: weekday }),
      sourceAutomationTime: savedTime,
    });
    await expect(save).toBeDisabled();
    await page.reload();
    await expect(frequency).toHaveText(label);
    await expect(time).toHaveValue(savedTime);
    if (weekday !== undefined) {
      await frequency.click();
      await expect(page.getByRole('option', { name: option, exact: true })).toHaveAttribute(
        'aria-selected',
        'true',
      );
    }
  }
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
