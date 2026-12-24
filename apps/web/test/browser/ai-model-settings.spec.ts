import { expect, test } from '@playwright/test';

test('连接测试使用模型草稿，保存后已打开的对话能重试原回复', async ({ page }) => {
  await page.goto('/settings#settings-model');
  const model = page.getByLabel('模型名称', { exact: true });
  const address = page.getByLabel('服务地址', { exact: true });
  const apiKey = page.getByLabel('API 密钥', { exact: true });
  const probe = page.getByRole('button', { name: '连接测试', exact: true });
  const save = page.getByRole('button', { name: '保存设置', exact: true });
  const notices = page.getByRole('region', { name: '通知', exact: true });
  const snapshot = { model: await model.inputValue(), address: await address.inputValue() };
  const chat = await page.context().newPage();
  try {
    await chat.goto('/interview');
    await chat.getByRole('button', { name: '新建会话', exact: true }).click();

    // 1、HTTP 成功但无有效测试结果时仍应失败；新地址不能借用现有密钥。
    await model.fill('fixture-invalid-probe');
    await probe.click();
    await expect(notices.getByText('模型连接失败，请检查服务地址、模型名称和密钥。')).toBeVisible();
    await address.fill(new URL('/other', snapshot.address).toString());
    await probe.click();
    await expect(notices.getByText('测试新服务地址时，请输入该地址的 API 密钥。')).toBeVisible();
    await model.fill('fixture-replacement');
    await apiKey.fill('browser-draft-key');
    const probeResult = (): Promise<number> =>
      page
        .waitForResponse(
          (response) =>
            response.url().endsWith('/api/settings/runtime') &&
            response.request().method() === 'POST',
        )
        .then((response) => response.status());
    const otherProbe = probeResult();
    await probe.click();
    expect(await otherProbe).toBe(200);
    await address.fill(snapshot.address);
    await apiKey.fill('');

    await model.fill('fixture-retired');
    await save.click();
    await expect(save).toBeDisabled();
    await chat.getByRole('textbox', { name: '消息', exact: true }).fill('保留这条原回答');
    const messages = chat.getByRole('list', { name: '对话消息' });
    const retry = chat.getByRole('button', { name: '重新生成', exact: true });
    await chat.getByRole('button', { name: '发送', exact: true }).click();
    await expect(retry).toBeEnabled();

    // 2、未保存的新模型探测成功，但对话继续使用旧模型；重试失败后仍可再用同一条消息。
    await model.fill('fixture-replacement');
    const activeProbe = probeResult();
    await probe.click();
    expect(await activeProbe).toBe(200);
    await expect(notices.getByText('模型连接成功：fixture-replacement').last()).toBeVisible();
    await expect(save).toBeEnabled();
    const oldAttempt = chat.waitForRequest(
      (request) => request.method() === 'POST' && request.url().includes('/api/ai/sessions/'),
    );
    await retry.click();
    const original = (await oldAttempt).postDataJSON() as { retryMessageId: string };
    expect(original.retryMessageId).toBeTruthy();
    await expect(retry).toBeEnabled();
    await expect(messages.getByText('生成失败。', { exact: true })).toBeVisible();

    // 3、无需刷新对话或重启服务，下一次点击走新模型且不重复追加用户消息。
    await save.click();
    await expect(save).toBeDisabled();
    const newAttempt = chat.waitForRequest(
      (request) => request.method() === 'POST' && request.url().includes('/api/ai/sessions/'),
    );
    await retry.click();
    expect((await newAttempt).postDataJSON()).toMatchObject({
      retryMessageId: original.retryMessageId,
    });
    await expect(messages.getByText('已由新模型重新生成', { exact: true })).toBeVisible();
    await expect(messages.getByText('保留这条原回答', { exact: true })).toHaveCount(1);
    await expect(retry).toHaveCount(0);
  } finally {
    await address.fill(snapshot.address);
    await model.fill(snapshot.model);
    await apiKey.fill('');
    if (await save.isEnabled()) {
      await save.click();
      await expect(save).toBeDisabled();
    }
    await chat.close();
  }
});
