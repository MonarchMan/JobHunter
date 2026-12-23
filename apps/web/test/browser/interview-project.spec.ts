import { expect, test } from '@playwright/test';

test('手机继续已有面试时可直接回答，并能用键盘展开会话设置', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/interview');
  const settings = page.getByRole('button', { name: '会话设置' });
  const message = page.getByRole('textbox', { name: '消息', exact: true });
  // 1、已有会话优先显示输入框，设置收起时表单字段移出键盘导航。
  await expect(settings).toHaveAttribute('aria-expanded', 'false');
  await expect(message).toBeInViewport();
  await expect(page.getByLabel('搜索对话')).toBeHidden();
  // 2、展开与收起均通过同一个原生按钮完成，键盘焦点留在触发处。
  await settings.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('搜索对话')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(settings).toHaveAttribute('aria-expanded', 'false');
  await expect(settings).toBeFocused();
});

test('会话按生成状态调整轮询，隐藏时停止并在恢复时立即读取', async ({ page }) => {
  await page.clock.install();
  let pending = true;
  let reads = 0;
  await page.route('**/api/ai/sessions/*', async (route) => {
    const id = route.request().url().split('/').at(-1);
    const message = {
      id: 'reply',
      role: 'assistant',
      status: pending ? 'pending' : 'completed',
      content: pending ? '' : `回复 ${String(++reads)}`,
    };
    await route.fulfill({
      json: { data: { session: { id, type: 'chat', title: '测试' }, messages: [message] } },
    });
  });
  await page.goto('/interview');
  await expect(page.getByText('正在生成…')).toBeVisible();
  pending = false;
  await page.clock.fastForward(2_100);
  await expect(page.getByText('回复 1')).toBeVisible();
  await page.clock.fastForward(10_000);
  const hide = (hidden: boolean): Promise<void> =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await hide(true);
  await page.clock.fastForward(60_000);
  expect(reads).toBe(1);
  await hide(false);
  await expect(page.getByText('回复 2')).toBeVisible();
});

test('历史会话持续可读，新会话支持两种类别和回答覆盖编辑', async ({ page }) => {
  await page.goto('/interview');
  await page.getByRole('button', { name: '项目面试', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'AI 对话', exact: true })).toBeVisible();
  await expect(
    page.getByText('为什么把模型调用放在事务提交之后，失败时如何保持任务可重试？'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: '暂停' })).toHaveCount(0);
  await page.getByRole('button', { name: '新建会话' }).click();
  await page.getByRole('combobox', { name: '提示词' }).click();
  await page.getByRole('option', { name: '日常对话', exact: true }).click();
  // 已提交的新会话可直接输入，不等待第二次详情请求。
  const reads: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'GET' && request.url().includes('/api/ai/sessions/'))
      reads.push(request.url());
  });
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('原始回答');
  expect(reads).toEqual([]);
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(
    page.getByRole('list', { name: '对话消息' }).getByText('原始回答', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: '修改回答', exact: true }).click();
  await page.getByRole('textbox', { name: '修改回答' }).fill('更新后的回答');
  await page.getByRole('button', { name: '保存回答' }).click();
  // 编辑框也包含新文字，等服务端回读后消息正文更新再刷新页面。
  const saved = page.getByRole('list', { name: '对话消息' }).getByRole('paragraph');
  await expect(saved.filter({ hasText: /^更新后的回答$/ })).toBeVisible();
  await expect(
    page.getByRole('list', { name: '对话消息' }).getByText('原始回答', { exact: true }),
  ).toHaveCount(0);
  await expect(page.getByText('测试流式回复', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toBeEnabled();
  await page.reload();
  await expect(page.getByText('更新后的回答', { exact: true })).toBeVisible();
  // 首发失败仍保留新旧两个输入框的草稿。
  const input = page.getByRole('textbox', { name: '消息', exact: true });
  await input.fill('旧会话草稿');
  await page.getByRole('button', { name: '新建会话' }).click();
  await input.fill('首发内容');
  await page.route(
    '**/api/ai/sessions/*',
    (route) => route.fulfill({ status: 400, json: { error: { message: '创建失败' } } }),
    { times: 1 },
  );
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByText('创建失败', { exact: true })).toBeVisible();
  await expect(input).toHaveValue('首发内容');
  await page.getByRole('button', { name: '原始回答', exact: true }).click();
  await expect(input).toHaveValue('旧会话草稿');
});
test('从项目发起对话，支持改名、消息检索、归档恢复和删除项目后继续阅读', async ({ page }) => {
  await page.goto('/interview');
  const button = (name: string): ReturnType<typeof page.getByRole> =>
    page.getByRole('button', { name, exact: true });
  await button('新建项目').click();
  await page.getByLabel('项目名称').fill('临时练习');
  const selections = [['/tmp/a', '/tmp/b', '/tmp/a'], [], ['/tmp/c']];
  await page.route('**/api/ai/project-folders', (route) =>
    route.fulfill({ json: { data: selections.shift() } }),
  );
  await button('添加文件夹').click();
  await expect(button('移除文件夹 a')).toHaveCount(1);
  await button('添加文件夹').click();
  await expect(button('移除文件夹 b')).toBeVisible();
  await button('移除文件夹 b').click();
  await button('添加文件夹').click();
  await expect(button('移除文件夹 c')).toBeVisible();
  await button('保存').click();
  await expect(button('临时练习')).toHaveAttribute('aria-expanded', 'false');
  await button('在 临时练习 下新建对话').click();
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('对话原文检索');
  await button('发送').click();
  await expect(page.getByText('测试流式回复', { exact: true })).toBeVisible();
  await expect(button('对话原文检索')).toBeVisible();
  await page.reload();
  await expect(button('临时练习')).toHaveAttribute('aria-expanded', 'false');
  await expect(button('对话原文检索')).toHaveCount(0);
  await button('临时练习').click();
  await button('管理 对话原文检索').click();
  await page.getByLabel('会话名称').fill('已重命名');
  await button('保存').click();
  await page.getByLabel('搜索对话').fill('原文检索');
  await button('管理 已重命名').click();
  await button('归档').click();
  await expect(button('已重命名')).toHaveCount(0);
  await button('已归档').click();
  await button('管理 已重命名').click();
  await button('恢复对话').click();
  await expect(button('已重命名')).toHaveCount(0);
  await button('返回全部').click();
  await button('管理项目 临时练习').click();
  await expect(button('移除文件夹 a')).toBeVisible();
  await expect(button('移除文件夹 b')).toHaveCount(0);
  await expect(button('移除文件夹 c')).toBeVisible();
  page.once('dialog', (dialog) => void dialog.accept());
  await button('移除本地项目').click();
  await expect(button('管理项目 临时练习')).toHaveCount(0);
  await button('已重命名').click();
  await expect(
    page.getByRole('list', { name: '对话消息' }).getByText('对话原文检索'),
  ).toBeVisible();
});
