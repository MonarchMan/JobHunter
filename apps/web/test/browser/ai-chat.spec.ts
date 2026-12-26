import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { saveSettingsPatch } from './settings-actions.js';

test.beforeEach(async ({ page }) => {
  await page.goto('/interview');
});

/** 使用空白对话发送首条消息，避免依赖上次选中的会话。 */
async function sendNewMessage(page: Page, text: string): Promise<void> {
  await page.getByRole('button', { name: '新建会话' }).click();
  await page.getByRole('textbox', { name: '消息', exact: true }).fill(text);
  await page.getByRole('button', { name: '发送', exact: true }).click();
}

test('生成中切换到新草稿，原回复独立完成并保留输入', async ({ page }) => {
  const create = page.getByRole('button', { name: '新建会话' });
  const input = page.getByRole('textbox', { name: '消息', exact: true });
  await sendNewMessage(page, '切换期间生成');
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

test('停止生成后切换模型并关闭流式输出，原对话可用新配置重试', async ({ page }) => {
  await sendNewMessage(page, '只发一次');
  await expect(page.getByText('测试流式', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '停止生成' }).click();
  await expect(page.getByText('本次生成已取消。')).toBeVisible();
  await expect(page.getByText('测试流式', { exact: true })).toHaveCount(0);
  // 已打开的对话也要遵循最新设置，结束后恢复夹具配置。
  const settings = await page.context().newPage();
  await settings.goto('/settings#settings-workflow');
  const streaming = settings.getByRole('switch', { name: '流式输出', exact: true });
  const model = settings.getByLabel('模型名称', { exact: true });
  const original = await model.inputValue();
  try {
    await streaming.uncheck();
    await model.fill('fixture-replacement');
    // 工作流先保存，模型随后写入；保存期间按钮也会禁用，需等最后一组响应。
    await saveSettingsPatch(settings, '/api/settings/runtime');
    // 模型端可以继续流式计量，页面收到的会话响应应为完整 JSON。
    const regenerated = page.waitForResponse(
      (res) => res.url().includes('/api/ai/sessions/') && res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: '重新生成' }).click();
    expect((await regenerated).headers()['content-type']).toContain('application/json');
    await expect(page.getByText('已由新模型重新生成', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('list', { name: '对话消息' }).getByText('只发一次', { exact: true }),
    ).toHaveCount(1);
  } finally {
    await streaming.check();
    await model.fill(original);
    await saveSettingsPatch(settings, '/api/settings/runtime');
  }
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
  await sendNewMessage(page, '断流测试');
  await expect(page.getByRole('alert').filter({ hasText: '回复连接中断' })).toBeVisible();
  await expect(page.getByText('正式内容', { exact: true })).toBeVisible();
  await expect(page.getByText('残缺草稿', { exact: true })).toHaveCount(0);
});

test('自定义 Markdown 角色可设为默认，首次发送后角色锁定', async ({ page }) => {
  const button = (name: string): ReturnType<typeof page.getByRole> =>
    page.getByRole('button', { name, exact: true });
  await button('提示词管理').click();
  await button('新增提示词').click();
  await page.getByLabel('提示词名称').fill('练习角色');
  await page.getByLabel('新提示词', { exact: true }).fill('请先询问测试范围。');
  await button('保存修改').click();
  await button('设为默认').click();
  await expect(button('默认角色')).toBeVisible();
  await button('返回对话').click();
  await button('新建会话').click();
  await expect(page.getByRole('combobox', { name: '提示词' })).toContainText('练习角色');
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('测试新角色');
  await button('发送').click();
  await expect(page.getByText('测试流式回复', { exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: '提示词' })).toHaveCount(0);
  await button('提示词管理').click();
  await button('模拟面试').click();
  await button('设为默认').click();
  await expect(button('默认角色')).toBeVisible();
  await button('练习角色').click();
  page.once('dialog', (dialog) => void dialog.accept());
  await button('删除').click();
  await expect(page.getByText(/已有对话使用的提示词不能删除/u)).toBeVisible();
});

test('日常对话修改回答后仅保留新正文，首发失败不覆盖其他会话草稿', async ({ page }) => {
  await page.getByRole('button', { name: '新建会话' }).click();
  await page.getByRole('combobox', { name: '提示词' }).click();
  await page.getByRole('option', { name: '日常对话', exact: true }).click();
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('原始回答');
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

test('通过项目管理会话，移除项目后仍可读取和删除对话', async ({ page }) => {
  const button = (name: string): ReturnType<typeof page.getByRole> =>
    page.getByRole('button', { name, exact: true });
  const menu = page.getByRole('menu', { name: '会话操作' });
  const item = (name: string): ReturnType<typeof menu.getByRole> =>
    menu.getByRole('menuitem', { name, exact: true });

  /** 移动会话后先将目标行滚到列表中部，防止右击时触发滚动并收起刚打开的菜单。 */
  async function openMenu(title: string): Promise<void> {
    const session = button(title);
    await session.evaluate((row) => {
      row.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    await session.click({ button: 'right' });
    await expect(menu).toBeVisible();
  }

  await button('新建项目').click();
  await page.getByLabel('项目名称').fill('临时练习');
  await page.route('**/api/ai/project-folders', (route) =>
    route.fulfill({ json: { data: ['/tmp/a', '/tmp/b', '/tmp/a'] } }),
  );
  await button('添加文件夹').click();
  await expect(button('移除文件夹 a')).toHaveCount(1);
  await button('移除文件夹 b').click();
  await button('保存').click();
  await expect(button('项目')).toHaveAttribute('aria-expanded', 'true');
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
  await openMenu('对话原文检索');
  await item('重命名').click();
  await page.getByLabel('会话名称').fill('已重命名');
  await page.getByLabel('会话名称').press('Enter');
  await openMenu('已重命名');
  await item('移至项目').focus();
  await page.keyboard.press('ArrowRight');
  const moves = page.getByRole('menu', { name: '移至项目' });
  const removeFromProject = moves.getByRole('menuitem', { name: '移出当前项目' });
  await removeFromProject.click();
  await expect(page.getByText('暂无对话', { exact: true })).toBeVisible();
  await openMenu('已重命名');
  await item('移至项目').hover();
  await moves.getByRole('menuitem', { name: '临时练习' }).click();
  await expect(page.getByText('暂无对话', { exact: true })).toHaveCount(0);
  await openMenu('已重命名');
  const downloaded = page.waitForEvent('download');
  await item('导出 Markdown').click();
  const download = await downloaded;
  expect(await readFile(await download.path(), 'utf8')).toContain(
    '# 已重命名\n\n## 我\n\n对话原文检索',
  );
  await page.getByLabel('搜索对话').fill('原文检索');
  await openMenu('已重命名');
  await item('归档').click();
  await expect(button('已重命名')).toHaveCount(0);
  await button('已归档').click();
  await openMenu('已重命名');
  await item('恢复对话').click();
  await expect(button('已重命名')).toHaveCount(0);
  await button('返回全部').click();
  await button('管理项目 临时练习').click();
  await expect(button('移除文件夹 a')).toBeVisible();
  await expect(button('移除文件夹 b')).toHaveCount(0);
  page.once('dialog', (dialog) => void dialog.accept());
  await button('移除本地项目').click();
  await expect(button('管理项目 临时练习')).toHaveCount(0);
  await button('已重命名').click();
  await expect(
    page.getByRole('list', { name: '对话消息' }).getByText('对话原文检索'),
  ).toBeVisible();
  await openMenu('已重命名');
  page.once('dialog', (dialog) => void dialog.accept());
  await item('删除').click();
  await expect(button('已重命名')).toHaveCount(0);
});
