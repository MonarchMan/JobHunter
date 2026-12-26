import { expect, test } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { saveSettingsButton, saveSettingsPatch } from './settings-actions.js';

test('跨区保存先校验，重试只提交失败组', async ({ page }) => {
  await page.goto('/settings');
  const shortcut = page.getByRole('button', { name: '快捷保存设置' });
  const save = saveSettingsButton(page);
  const channels = page.getByRole('group', { name: '同步招聘渠道' });
  await expect(channels.getByRole('radio', { checked: true })).toHaveCount(1);
  await expect(page.getByRole('combobox', { name: '默认职位排序' })).toBeVisible();

  const batches = page.getByLabel('每次采集批数');
  const worker = page.getByLabel('同时运行的网络任务上限');
  const nextLimit = (await worker.inputValue()) === '5' ? '6' : '5';
  const nextBatches = (await batches.inputValue()) === '9' ? '8' : '9';
  // 首次拒绝并发设置，已写入的采集设置无需重发。
  const changes: string[] = [];
  await page.route('**/api/settings/runtime', async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    const { group } = route.request().postDataJSON() as { group: string };
    changes.push(group);
    if (group === 'worker' && changes.filter((item) => item === 'worker').length === 1)
      return route.fulfill({ status: 400, json: { error: { message: '并发设置暂时不可用。' } } });
    return route.continue();
  });
  await batches.fill(nextBatches);
  await worker.fill('33');
  await shortcut.click();
  await expect(worker).toBeFocused();
  expect(changes).toEqual([]);
  await worker.fill(nextLimit);
  await shortcut.click();
  await expect(page.getByRole('region', { name: '通知' })).toContainText('部分设置已保存');
  await expect(worker).toHaveValue(nextLimit);
  await save.click();
  await expect(shortcut).toHaveCount(0);
  expect(changes).toEqual(['collection', 'worker', 'worker']);
  await page.reload();
  await expect(batches).toHaveValue(nextBatches);
  await expect(worker).toHaveValue(nextLimit);
});

test('自动评分与建议独立保存，最后一项评分关闭时收起子选项', async ({ page }) => {
  await page.goto('/settings');
  const scoring = page.getByRole('switch', { name: /^同步后自动评分/ });
  const advice = page.getByRole('switch', { name: /^自动生成求职建议/ });
  const rules = page.getByRole('switch', { name: '规则评分', exact: true });
  const model = page.getByRole('switch', { name: '模型评分', exact: true });
  await expect(page.getByRole('switch', { name: '自动执行职位理解' })).toHaveCount(0);
  await scoring.uncheck();
  await expect(model).toBeHidden();
  await scoring.press('Space');
  await expect(rules).toBeChecked();
  await expect(model).toBeChecked();
  expect(
    (await new AxeBuilder({ page }).include('#settings-workflow').analyze()).violations,
  ).toEqual([]);
  await model.uncheck();
  await advice.check();
  const result = await saveSettingsPatch(page);
  expect(result.request().postDataJSON()).toMatchObject({
    automaticRuleScoringEnabled: true,
    automaticModelScoringEnabled: false,
  });
  await expect(saveSettingsButton(page)).toBeDisabled();
  await page.reload();
  await expect(rules).toBeChecked();
  await expect(model).not.toBeChecked();
  await rules.click();
  await expect(scoring).not.toBeChecked();
  await expect(model).toBeHidden();
  await expect(advice).toBeChecked();
});

test('窄屏修改定时同步星期，恢复每天后保留原时间', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/settings');
  const frequency = page.getByRole('combobox', { name: '同步频率', exact: true });
  const time = page.getByRole('textbox', { name: '执行时间', exact: true });
  const savedTime = await time.inputValue();
  const scheduled = page.getByRole('switch', { name: '定时同步职位' });
  await scheduled.uncheck();
  await expect(frequency).toBeDisabled();
  await scheduled.check();
  await frequency.click();
  await page.getByRole('option', { name: '每周', exact: true }).click();
  for (const [choice, expected] of [
    ['周三', '每周三'],
    ['周日', '每周日'],
    ['每天', '每天'],
  ] as const) {
    if (choice === '每天') await page.getByRole('option', { name: '返回同步频率' }).click();
    await page.getByRole('option', { name: choice, exact: true }).click();
    await saveSettingsPatch(page);
    await expect(saveSettingsButton(page)).toBeDisabled();
    await page.reload();
    await expect(frequency).toHaveText(expected);
    await expect(time).toHaveValue(savedTime);
    if (choice !== '每天') await frequency.click();
  }
});

test('探测模型草稿拒绝无效响应和跨地址复用密钥', async ({ page }) => {
  await page.goto('/settings#settings-model');
  const model = page.getByLabel('模型名称', { exact: true });
  const address = page.getByLabel('服务地址', { exact: true });
  const probe = page.getByRole('button', { name: '连接测试', exact: true });
  const notices = page.getByRole('region', { name: '通知' });
  await model.fill('fixture-invalid-probe');
  await probe.click();
  await expect(notices).toContainText('模型连接失败');
  await address.fill(new URL('/other', await address.inputValue()).href);
  await probe.click();
  await expect(notices).toContainText('测试新服务地址时，请输入该地址的 API 密钥');
  await model.fill('fixture-replacement');
  await page.getByLabel('API 密钥', { exact: true }).fill('browser-draft-key');
  await probe.click();
  await expect(notices).toContainText('模型连接成功：fixture-replacement');
  await expect(saveSettingsButton(page)).toBeEnabled();
});

test('系统清理先预览再确认，清理和备份都等待后台结果', async ({ page }) => {
  // 只验证预览、确认令牌和任务状态流转，夹具不执行实际清理。
  const tasks = {
    confirm: '018f0000-0000-7000-8000-000000000902',
    backup: '018f0000-0000-7000-8000-000000000903',
  };
  const commands: string[] = [];
  const polls: (string | null)[] = [];
  await page.route('**/api/settings/runtime', async (route) => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    const payload = request.postDataJSON() as { action: string; confirmationToken?: string };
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
  await page.goto('/settings#settings-maintenance');
  const notices = page.getByRole('region', { name: '通知' });
  await page.getByRole('button', { name: '预览系统清理' }).click();
  const confirm = page.getByRole('button', { name: '确认清理 10 项' });
  await expect(confirm).toBeVisible();
  expect(polls).toEqual([]);
  await confirm.click();
  await expect(notices.getByText('系统数据清理完成，共删除 10 项。')).toBeVisible();
  await page.getByRole('button', { name: '立即备份' }).click();
  await page.getByText('备份列表（1）').click();
  await page.getByRole('button', { name: '恢复', exact: true }).click();
  await expect(page.locator('code').filter({ hasText: 'backup restore' })).toContainText(
    'C:/fixture-backup',
  );
  expect(commands).toEqual(['cleanupPreview', 'cleanupConfirm', 'create']);
  expect(polls).toEqual([tasks.confirm, tasks.backup]);
});
