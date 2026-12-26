import { expect, test } from '@playwright/test';

test('首屏及正常 SSE 回复无需详情请求，正式消息仍可从数据库读取', async ({ page }) => {
  const reads: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'GET' && /\/api\/ai\/sessions(?:\/|\?detail=)/u.test(request.url()))
      reads.push(request.url());
  });
  await page.goto('/interview');
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toBeEditable();
  expect(reads).toEqual([]);
  await page.getByRole('button', { name: '新建会话' }).click();
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('请继续追问');
  const request = page.waitForRequest(
    (value) => value.url().includes('/api/ai/sessions/') && value.method() === 'POST',
  );
  const response = page.waitForResponse(
    (value) => value.url().includes('/api/ai/sessions/') && value.request().method() === 'POST',
  );
  await page.getByRole('button', { name: '发送', exact: true }).click();
  expect((await request).postDataJSON()).toMatchObject({ stream: true });
  expect((await response).headers()['content-type']).toContain('text/event-stream');
  await expect(page.getByText('测试流式', { exact: true })).toBeVisible();
  const conversations = page.getByRole('button', { name: '对话', exact: true });
  await conversations.click();
  await expect(page.getByText('测试流式回复', { exact: true })).toBeVisible();
  await expect(conversations).toHaveAttribute('aria-expanded', 'false');
  await conversations.click();
  await expect(page.getByRole('button', { name: '请继续追问', exact: true })).toBeVisible();
  const input = page.getByRole('textbox', { name: '消息', exact: true });
  await expect(input).toBeEditable();
  await expect(input).toHaveValue('');
  expect(reads).toEqual([]);
  const persisted = await page.request.get((await request).url());
  expect(await persisted.json()).toMatchObject({
    data: { messages: [{ role: 'user' }, { content: '测试流式回复', status: 'completed' }] },
  });
});

test('生成中切换到新草稿，原回复独立完成并保留输入', async ({ page }) => {
  await page.goto('/interview');
  const create = page.getByRole('button', { name: '新建会话' });
  const input = page.getByRole('textbox', { name: '消息', exact: true });
  await create.click();
  await input.fill('切换期间生成');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByText('测试流式', { exact: true })).toBeVisible();
  await create.click();
  await input.fill('另一段草稿');
  await expect(page.getByText('已完成', { exact: true })).toBeVisible();
  await expect(page.getByText('测试流式回复', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '切换期间生成', exact: true }).click();
  await expect(page.getByText('测试流式回复', { exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: '提示词' })).toHaveCount(0);
  await create.click();
  await expect(input).toHaveValue('另一段草稿');
});

test('另一窗口修改会话后发送，流仍可继续且最终回读新版会话', async ({ page }) => {
  await page.goto('/interview');
  await page.getByRole('button', { name: '新建会话' }).click();
  const input = page.getByRole('textbox', { name: '消息', exact: true });
  const send = page.getByRole('button', { name: '发送', exact: true });
  const posted = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().includes('/api/ai/sessions/'),
  );
  const title = '同步新版会话 ' + String(Date.now());
  await input.fill(title);
  await send.click();
  const endpoint = (await posted).url();
  await expect(input).toBeEditable();
  const updated = await page.evaluate(
    async ({ endpoint, title }) => {
      const csrf = (await fetch('/api/csrf').then((response) => response.json())) as {
        data: { token: string };
      };
      const id = endpoint.split('/').at(-1);
      const response = await fetch('/api/ai/sessions', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', 'x-jobhunter-csrf': csrf.data.token },
        body: JSON.stringify({ id, title }),
      });
      return response.status;
    },
    { endpoint, title: title + ' 新标题' },
  );
  expect(updated).toBe(200);
  const reread = page.waitForResponse(
    (response) => response.request().method() === 'GET' && response.url() === endpoint,
  );
  await input.fill('新版会话中的新消息');
  await send.click();
  expect((await reread).ok()).toBe(true);
  await expect(input).toBeEditable();
  await expect(page.getByRole('heading', { name: title + ' 新标题' })).toBeVisible();
  await expect(page.getByText('测试流式回复', { exact: true })).toHaveCount(2);
});

test('停止流式回复后可以复用原回答重新生成', async ({ page }) => {
  await page.goto('/interview');
  await page.getByRole('button', { name: '新建会话' }).click();
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('只发一次');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByText('测试流式', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '停止生成' }).click();
  await expect(page.getByText('本次生成已取消。')).toBeVisible();
  await expect(page.getByText('测试流式', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '重新生成' }).click();
  await expect(page.getByText('测试流式回复', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('list', { name: '对话消息' }).getByText('只发一次', { exact: true }),
  ).toHaveCount(1);
});

test('流式连接提前结束时清除草稿，并回读正式内容', async ({ page }) => {
  await page.route('**/api/ai/sessions/*', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({
        contentType: 'text/event-stream',
        body: 'event: start\ndata: {"messageId":"reply"}\n\nevent: draft\ndata: {"messageId":"reply","text":"残缺草稿"}\n\n',
      });
      return;
    }
    const id = route.request().url().split('/').at(-1);
    await route.fulfill({
      json: {
        data: {
          session: { id, type: 'interview', title: '断流测试' },
          messages: [{ id: 'reply', role: 'assistant', status: 'completed', content: '正式内容' }],
        },
      },
    });
  });
  await page.goto('/interview');
  await page.getByRole('button', { name: '新建会话' }).click();
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('断流测试');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: '回复连接中断' })).toBeVisible();
  await expect(page.getByText('正式内容', { exact: true })).toBeVisible();
  await expect(page.getByText('残缺草稿', { exact: true })).toHaveCount(0);
});

test('流式输出设置可持久关闭，已打开的面试页改用完整 JSON 响应', async ({ page }) => {
  await page.goto('/interview');
  const settings = await page.context().newPage();
  await settings.goto('/settings#settings-workflow');
  const toggle = settings.getByRole('switch', { name: '流式输出', exact: true });
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  const saved = settings.waitForResponse(
    (response) =>
      response.url().endsWith('/api/settings') && response.request().method() === 'PATCH',
  );
  await settings.getByRole('button', { name: '保存设置', exact: true }).click();
  expect((await saved).status()).toBe(200);
  await expect(settings.getByRole('button', { name: '保存设置', exact: true })).toBeDisabled();
  await settings.reload();
  await expect(toggle).not.toBeChecked();
  await settings.close();

  await page.getByRole('button', { name: '新建会话' }).click();
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('请完整回答');
  const request = page.waitForRequest(
    (value) => value.url().includes('/api/ai/sessions/') && value.method() === 'POST',
  );
  const response = page.waitForResponse(
    (value) => value.url().includes('/api/ai/sessions/') && value.request().method() === 'POST',
  );
  await page.getByRole('button', { name: '发送', exact: true }).click();
  expect((await request).postDataJSON()).toMatchObject({ stream: true });
  expect((await response).headers()['content-type']).toContain('application/json');
  await expect(page.getByText('测试流式回复', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toHaveValue('');
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('停止非流式');
  const posted = page.waitForRequest(
    (value) => value.url().includes('/api/ai/sessions/') && value.method() === 'POST',
  );
  await page.getByRole('button', { name: '发送', exact: true }).click();
  const sent = await posted;
  // 等待服务端接受本轮回答，避免测试只取消了尚未发出的请求。
  await expect
    .poll(
      async () => {
        const result = await page.request.get(sent.url());
        const body = (await result.json()) as { data: { messages: { status: string }[] } };
        return body.data.messages.at(-1)?.status;
      },
      { intervals: [25, 50, 100] },
    )
    .toBe('pending');
  await page.getByRole('button', { name: '停止生成' }).click();
  await expect(page.getByText('本次生成已取消。')).toBeVisible();
});
