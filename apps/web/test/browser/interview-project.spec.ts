import { expect, test } from '@playwright/test';

test('手机继续已有面试时可直接回答，并能用键盘展开会话设置', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/interview');
  const settings = page.getByRole('button', { name: '会话设置' });
  const message = page.getByRole('textbox', { name: '消息', exact: true });
  // 1、已有会话优先显示输入框，设置收起时表单字段移出键盘导航。
  await expect(settings).toHaveAttribute('aria-expanded', 'false');
  await expect(message).toBeInViewport();
  await expect(page.getByLabel('会话名称')).toBeHidden();
  // 2、展开与收起均通过同一个原生按钮完成，键盘焦点留在触发处。
  await settings.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('会话名称')).toBeVisible();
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
  await page.getByRole('combobox', { name: '选择会话' }).click();
  await page.getByRole('option', { name: '项目面试', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'AI 模拟面试', exact: true })).toBeVisible();
  await expect(
    page.getByText('为什么把模型调用放在事务提交之后，失败时如何保持任务可重试？'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: '暂停' })).toHaveCount(0);
  await page.getByLabel('会话名称').fill('日常对话测试');
  await page.getByRole('combobox', { name: '会话类别' }).click();
  await page.getByRole('option', { name: '日常对话', exact: true }).click();
  await page.getByRole('button', { name: '新建会话' }).click();
  await expect(page.getByRole('heading', { name: '日常对话测试' })).toBeVisible();
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('原始回答');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByText('原始回答', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '修改回答', exact: true }).click();
  await page.getByRole('textbox', { name: '修改回答' }).fill('更新后的回答');
  await page.getByRole('button', { name: '保存回答' }).click();
  // 编辑框也包含新文字，等服务端回读后消息正文更新再刷新页面。
  const saved = page.getByRole('list', { name: '对话消息' }).getByRole('paragraph');
  await expect(saved.filter({ hasText: /^更新后的回答$/ })).toBeVisible();
  await expect(page.getByText('原始回答', { exact: true })).toHaveCount(0);
  await expect(page.getByText('测试流式回复', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toBeEnabled();
  await page.reload();
  await expect(page.getByText('更新后的回答', { exact: true })).toBeVisible();
  // 切换到新会话时清除上一会话的编辑状态和未发送草稿。
  await page.getByRole('button', { name: '修改回答', exact: true }).click();
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('旧会话草稿');
  await page.getByLabel('会话名称').fill('另一个会话');
  await page.getByRole('button', { name: '新建会话' }).click();
  await expect(page.getByRole('heading', { name: '另一个会话', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toHaveValue('');
  await expect(page.getByRole('textbox', { name: '修改回答', exact: true })).toHaveCount(0);
});
