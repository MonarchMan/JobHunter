import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('无脚本首屏直接呈现会话和输入区，面经加载占位不遮挡对话', async ({ browser, baseURL }) => {
  if (!baseURL) throw new Error('缺少夹具地址');
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false });
  try {
    await page.goto('/interview');
    await expect(page.getByLabel('消息', { exact: true })).toBeVisible();
    await expect(page.getByRole('list', { name: '对话消息' })).toBeVisible();
    const history = page.getByRole('list', { name: '对话消息' });
    await expect(history.getByRole('paragraph').last()).toBeVisible();
    await expect(page.getByRole('status', { name: '正在加载面试准备' })).toHaveCount(0);
  } finally {
    await page.close();
  }
});

test('直达对话不建立分区订阅，首次离开时连接，返回时保留原订阅', async ({ page }) => {
  await page.addInitScript(() => {
    class Stream extends EventTarget {
      constructor(url: string) {
        super();
        if (url === '/api/data-revisions') performance.mark('分区订阅');
      }
      close(): void {
        performance.mark('断开订阅');
      }
    }
    Object.defineProperty(window, 'EventSource', { value: Stream });
  });
  const count = (name: string): Promise<number> =>
    page.evaluate((key) => performance.getEntriesByName(key).length, name);
  const nav = page.getByRole('navigation', { name: '主导航' });
  await page.goto('/interview');
  await page.getByRole('button', { name: '新建会话' }).click();
  await expect(page.getByRole('button', { name: '进入全屏' })).toBeHidden();
  expect(await count('分区订阅')).toBe(0);
  await nav.getByRole('link', { name: '职位', exact: true }).click();
  await expect.poll(() => count('分区订阅')).toBe(1);
  await nav.getByRole('link', { name: '面试准备', exact: true }).click();
  await expect(page.getByRole('button', { name: '新建会话' })).toBeVisible();
  expect(await count('分区订阅')).toBe(1);
  expect(await count('断开订阅')).toBe(0);
});

test('首次选择与原详情接口返回相同的最近一页，拒绝混合索引参数', async ({ request }) => {
  const list = await request.get('/api/ai/sessions');
  const { data } = (await list.json()) as { data: { id: string }[] };
  const id = data[0]?.id;
  if (!id) throw new Error('缺少夹具会话');
  const latest = await request.get('/api/ai/sessions', { params: { detail: id } });
  const history = await request.get('/api/ai/sessions/' + id);
  expect(latest.ok()).toBe(true);
  expect(await latest.json()).toEqual(await history.json());
  const thread = await request.get('/api/ai/sessions', { params: { detail: id, view: 'thread' } });
  const { data: page } = (await thread.json()) as { data: { messages: object[] } };
  expect(page.messages[0]).toMatchObject({ id: expect.any(String), updatedAt: expect.any(Number) });
  expect(page.messages[0]).not.toHaveProperty('sessionId');
  expect(page.messages[0]).not.toHaveProperty('createdAt');
  for (const query of [
    'detail=',
    'detail=a&detail=b',
    'detail=a&q=b',
    'view=thread',
    'detail=a&view=x',
  ]) {
    expect((await request.get('/api/ai/sessions?' + query)).status()).toBe(400);
  }
});

test('等待脚本时保留侧栏布局，接管交互后的首次点击能打开会话', async ({ page }) => {
  const release = Promise.withResolvers<undefined>();
  let held = false;
  await page.route('**/_next/static/chunks/*.js', async (route) => {
    held = true;
    await release.promise;
    await route.continue();
  });
  const workspace = page.getByRole('region', { name: 'AI 对话' });
  const sidebar = workspace.locator('aside');
  const session = workspace.getByRole('button', { name: '项目面试', exact: true });
  try {
    await page.goto('/interview', { waitUntil: 'commit' });
    await expect.poll(() => held).toBe(true);
    await expect(sidebar.getByText('项目面试', { exact: true })).toBeVisible();
    await expect(sidebar).toHaveAttribute('aria-busy', 'true');
    const focused = await session.evaluate((button) => {
      button.focus();
      return button === document.activeElement;
    });
    expect(focused).toBe(false);
  } finally {
    release.resolve(undefined);
  }
  await session.click();
  await expect(
    workspace.getByText('为什么把模型调用放在事务提交之后，失败时如何保持任务可重试？'),
  ).toBeVisible();
  // 解除启动等待后，全屏仍隔离侧栏，退出时恢复键盘操作。
  await workspace.getByRole('button', { name: '进入全屏' }).click();
  await expect(sidebar).toHaveAttribute('inert', '');
  await page.keyboard.press('Escape');
  await expect(sidebar).not.toHaveAttribute('inert', '');
  await expect(sidebar).not.toHaveAttribute('aria-busy', 'true');
  await session.focus();
  await expect(session).toBeFocused();
});

test('按需读取会话和提示词，切换时丢弃迟到的正文并保留草稿', async ({ page }) => {
  const release = Promise.withResolvers<undefined>();
  let details = 0;
  let prompts = 0;
  await page.route('**/api/ai/sessions?q=*', (route) =>
    route.fulfill({ json: { data: [{ id: 'other', title: '另一段历史', pinnedAt: null }] } }),
  );
  await page.route('**/api/ai/sessions?detail=*', async (route) => {
    const attempt = ++details;
    if (attempt === 1) await release.promise;
    await route.fulfill({
      json: {
        data: {
          session: { id: 'other', title: '另一段历史' },
          messages: [
            {
              id: 'answer',
              role: 'assistant',
              status: 'completed',
              content: '正文 ' + String(attempt),
            },
          ],
        },
      },
    });
  });
  await page.route('**/api/ai/prompts', async (route) => {
    prompts++;
    await route.continue();
  });
  await page.goto('/interview');
  const button = (name: string): ReturnType<typeof page.getByRole> =>
    page.getByRole('button', { name, exact: true });
  const input = page.getByRole('textbox', { name: '消息', exact: true });
  await button('新建会话').click();
  await input.fill('本地草稿');
  await page.getByLabel('搜索对话').fill('历史');
  const other = button('另一段历史');
  await expect(other).toBeVisible();
  expect(details).toBe(0);
  try {
    await other.click();
    await expect.poll(() => details).toBe(1);
    await button('新建会话').click();
    await expect(input).toHaveValue('本地草稿');
    await other.click();
    await expect(page.getByText('正文 2', { exact: true })).toBeVisible();
  } finally {
    release.resolve(undefined);
  }
  expect(prompts).toBe(0);
  await button('提示词管理').click();
  await expect(page.locator('section[aria-label="提示词管理"] textarea')).toBeVisible();
  await button('返回对话').click();
  await expect(page.getByText('正文 2', { exact: true })).toBeVisible();
  expect(details).toBe(2);
  expect(prompts).toBe(1);
});

test('键盘首次选择失败时只在前台重读，恢复后不重复发起首读', async ({ page }) => {
  const session = { id: 'keyboard', title: '键盘打开的会话', pinnedAt: null };
  let reads = 0;
  await page.clock.install();
  await page.route('**/api/ai/sessions?q=*', (route) =>
    route.fulfill({ json: { data: [session] } }),
  );
  await page.route('**/api/ai/sessions?detail=keyboard&view=thread', async (route) => {
    if (++reads === 1) {
      await route.fulfill({ status: 503, json: { error: { message: '暂时不可用' } } });
      return;
    }
    const messages = [
      { id: 'one', role: 'assistant', sequence: 1, content: '恢复后的正文', status: 'completed' },
    ];
    await route.fulfill({ json: { data: { session, messages } } });
  });
  await page.goto('/interview');
  await expect(page.locator('section[aria-label="AI 对话"] aside')).not.toHaveAttribute(
    'aria-busy',
    'true',
  );
  await page.getByLabel('搜索对话').fill(session.title);
  const row = page.getByRole('button', { name: session.title, exact: true });
  await row.press('Enter');
  await expect(page.getByText('读取会话失败。')).toBeVisible();
  const hide = (hidden: boolean): Promise<void> =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await hide(true);
  await page.clock.fastForward(10_000);
  expect(reads).toBe(1);
  await hide(false);
  await expect(page.getByText('恢复后的正文')).toBeVisible();
  await expect(page.getByText('读取会话失败。')).toHaveCount(0);
  await page.clock.fastForward(5_000);
  expect(reads).toBe(2);
});

test('切回最近会话复用历史并保留阅读位置，隐藏列表不接受焦点且最多一个', async ({ page }) => {
  const sessions = ['甲', '乙', '丙'].map((name, index) => ({
    id: 'history-' + String(index),
    title: '历史会话' + name,
    pinnedAt: null,
  }));
  const reads: string[] = [];
  await page.route('**/api/ai/sessions?q=*', (route) =>
    route.fulfill({ json: { data: sessions } }),
  );
  await page.route('**/api/ai/sessions?detail=history-*', async (route) => {
    const id = new URL(route.request().url()).searchParams.get('detail');
    const session = sessions.find((item) => item.id === id);
    if (!session) throw new Error('读取了未选中的会话');
    reads.push(session.id);
    const messages = Array.from({ length: 24 }, (_, index) => ({
      id: session.id + '-' + String(index),
      sequence: index + 1,
      role: index % 2 ? 'assistant' : 'user',
      status: 'completed',
      content: session.title + '消息' + String(index),
    }));
    await route.fulfill({ json: { data: { session, messages } } });
  });
  await page.goto('/interview');
  await expect(page.locator('section[aria-label="AI 对话"] aside')).not.toHaveAttribute(
    'aria-busy',
    'true',
  );
  await page.getByLabel('搜索对话').fill('历史会话');
  const select = (name: string): Promise<void> =>
    page.getByRole('button', { name: '历史会话' + name, exact: true }).click();
  const list = page.getByRole('list', { name: '对话消息' });
  const input = page.getByRole('textbox', { name: '消息', exact: true });
  // 1、向上阅读并留下草稿。等滚动事件送达，保留原节点用于核对切回时是否重建。
  await select('甲');
  await expect(list.getByText('历史会话甲消息23')).toBeVisible();
  // 分批绘制完成后同一页须完整，最后一条仍在视口内。
  await expect(list.getByRole('listitem')).toHaveCount(24);
  await expect(list.getByText('历史会话甲消息23')).toBeInViewport();
  await input.fill('留在甲的草稿');
  const original = await list.elementHandle();
  await list.evaluate(
    (element) =>
      new Promise<void>((resolve) => {
        element.addEventListener(
          'scroll',
          () => {
            resolve();
          },
          { once: true },
        );
        element.scrollTop = 120;
      }),
  );
  // 2、隐藏历史不出现在可访问树中，也不能被脚本聚焦。
  await select('乙');
  await expect(list.getByText('历史会话乙消息23')).toBeVisible();
  await expect(list).toHaveCount(1);
  await expect(input).toHaveValue('');
  expect(
    await original.evaluate((element) => {
      const button = element.querySelector('button');
      button?.focus();
      return (
        element.isConnected &&
        !!button &&
        button !== document.activeElement &&
        !element.getClientRects().length
      );
    }),
  ).toBe(true);
  // 3、切回后不重新请求详情。再打开第三个会话，页面最多保留两个列表。
  await select('甲');
  await expect(input).toHaveValue('留在甲的草稿');
  expect(await list.evaluate((element, previous) => element === previous, original)).toBe(true);
  await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBe(120);
  await select('丙');
  await expect(list.getByText('历史会话丙消息23')).toBeVisible();
  await expect(page.locator('ol[aria-label="对话消息"]')).toHaveCount(2);
  expect(reads).toEqual(['history-0', 'history-1', 'history-2']);
  await original.dispose();
});

test('折叠分组保留当前对话和草稿，清空搜索后恢复原视图', async ({ page }) => {
  await page.goto('/interview');
  const sidebar = page.locator('aside').filter({ has: page.getByLabel('搜索对话') });
  const button = (name: string): ReturnType<typeof sidebar.getByRole> =>
    sidebar.getByRole('button', { name, exact: true });
  const search = sidebar.getByRole('searchbox', { name: '搜索对话' });
  const input = page.getByRole('textbox', { name: '消息', exact: true });
  await button('项目面试').click();
  await expect(button('项目面试')).toHaveAttribute('aria-current', 'true');
  await input.fill('未发送的追问');
  const reads: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/ai/sessions')) reads.push(request.url());
  });
  await button('项目').press('Enter');
  await expect(button('项目')).toHaveAttribute('aria-expanded', 'false');
  await expect(button('项目面试')).toBeVisible();
  await button('对话').press('Space');
  await expect(button('对话')).toBeFocused();
  await expect(button('项目面试')).toBeHidden();
  await expect(button('新建项目')).toBeVisible();
  await expect(button('已归档')).toBeVisible();
  await expect(input).toHaveValue('未发送的追问');
  expect(reads).toEqual([]);

  const response = page.waitForResponse((result) => {
    const url = new URL(result.url());
    return url.pathname === '/api/ai/sessions' && url.searchParams.get('q') === '项目面试';
  });
  await search.fill('项目面试');
  await response;
  await expect(button('项目面试')).toBeVisible();
  await search.clear();
  await expect(button('项目')).toHaveAttribute('aria-expanded', 'false');
  await expect(button('对话')).toHaveAttribute('aria-expanded', 'false');
  await button('已归档').click();
  await expect(button('对话')).toHaveAttribute('aria-expanded', 'true');
  await button('返回全部').click();
  await expect(button('对话')).toHaveAttribute('aria-expanded', 'false');
  await button('对话').click();
  await expect(button('项目面试')).toHaveAttribute('aria-current', 'true');
  await expect(input).toHaveValue('未发送的追问');
});

test('窄屏新建项目时长目录名不挤出弹窗操作，关闭后焦点返回入口', async ({ page }) => {
  const folder = 'project-with-a-very-long-directory-name-without-spaces'.repeat(2);
  await page.route('**/api/ai/project-folders', (route) =>
    route.fulfill({ json: { data: ['/tmp/' + folder] } }),
  );
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/interview');
  await page.getByRole('button', { name: '会话设置' }).click();
  const create = page.getByRole('button', { name: '新建项目' });
  await create.click();
  const dialog = page.getByRole('dialog', { name: '新建项目' });
  await dialog.getByLabel('项目名称').fill('移动端项目');
  await dialog.getByRole('button', { name: '添加文件夹' }).click();
  const remove = dialog.getByRole('button', { name: '移除文件夹 ' + folder });
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 640 });
    await expect(remove).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('button', { name: '关闭' })).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('button', { name: '保存' })).toBeInViewport({ ratio: 1 });
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await remove.click();
  await expect(remove).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(create).toBeFocused();
});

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
  await expect(page.locator('section[aria-label="AI 对话"] aside')).not.toHaveAttribute(
    'aria-busy',
    'true',
  );
  await settings.focus();
  await expect(settings).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('搜索对话')).toBeVisible();
  // 3、关闭和重新打开移动端侧栏时保留内部的分组折叠状态。
  const session = page.getByRole('button', { name: '项目面试', exact: true });
  const conversations = page.getByRole('button', { name: '对话', exact: true });
  await conversations.click();
  await expect(session).toBeHidden();
  await settings.click();
  await settings.click();
  await expect(conversations).toHaveAttribute('aria-expanded', 'false');
  await conversations.click();
  await expect(session).toBeVisible();
  // 4、触屏长按只打开菜单，松手不会选中会话或收起侧栏。
  // 前序用例可能已增加多行会话。触屏坐标必须落在固定顶栏和底部导航之间。
  await session.evaluate((button) => {
    button.scrollIntoView({ block: 'center', behavior: 'instant' });
  });
  const box = await session.boundingBox();
  if (!box) throw new Error('会话行未显示。');
  const touch = await page.context().newCDPSession(page);
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
  });
  const menu = page.getByRole('menu', { name: '会话操作' });
  await expect(menu).toBeInViewport();
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await settings.focus();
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
  // 首屏已随 HTML 提供历史；恢复可见触发首次校验，之后才进入生成轮询。
  const fullscreen = page.getByRole('button', { name: '进入全屏' });
  await fullscreen.click();
  await page.getByRole('button', { name: '退出全屏' }).click();
  const hide = (hidden: boolean): Promise<void> =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await hide(false);
  await expect(page.getByText('正在生成…')).toBeVisible();
  pending = false;
  await page.clock.fastForward(2_100);
  await expect(page.getByText('回复 1')).toBeVisible();
  await page.clock.fastForward(10_000);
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
    if (request.method() === 'GET' && /\/api\/ai\/sessions(?:\/|\?detail=)/u.test(request.url()))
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
  const readCount = reads.length;
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByText('创建失败', { exact: true })).toBeVisible();
  expect(reads).toHaveLength(readCount);
  await expect(input).toHaveValue('首发内容');
  await page.getByRole('button', { name: '原始回答', exact: true }).click();
  await expect(input).toHaveValue('旧会话草稿');
});
test('从项目发起对话，并通过会话右键菜单管理、移动和导出', async ({ page }) => {
  await page.goto('/interview');
  const button = (name: string): ReturnType<typeof page.getByRole> =>
    page.getByRole('button', { name, exact: true });
  const menu = page.getByRole('menu', { name: '会话操作' });
  const item = (name: string): ReturnType<typeof menu.getByRole> =>
    menu.getByRole('menuitem', { name, exact: true });
  await button('新建项目').click();
  await expect(page.getByLabel('项目名称')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button('新建项目')).toBeFocused();
  await button('项目').click();
  await expect(button('项目')).toHaveAttribute('aria-expanded', 'false');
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
  await expect(button('项目')).toHaveAttribute('aria-expanded', 'true');
  await expect(button('临时练习')).toHaveAttribute('aria-expanded', 'false');
  await button('在 临时练习 下新建对话').click();
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('对话原文检索');
  await button('发送').click();
  await expect(page.getByText('测试流式回复', { exact: true })).toBeVisible();
  await expect(button('对话原文检索')).toBeVisible();
  await button('项目').click();
  await expect(button('临时练习')).toBeHidden();
  await expect(button('对话原文检索')).toBeHidden();
  await button('项目').click();
  await expect(button('临时练习')).toHaveAttribute('aria-expanded', 'true');
  await expect(button('对话原文检索')).toBeVisible();
  await page.reload();
  await expect(button('临时练习')).toHaveAttribute('aria-expanded', 'false');
  await expect(button('对话原文检索')).toHaveCount(0);
  await button('临时练习').click();
  await button('对话原文检索').click({ button: 'right' });
  await expect(menu.getByRole('menuitem')).toHaveText([
    '置顶',
    '重命名',
    '移至项目',
    '导出 Markdown',
    '归档',
    '删除',
  ]);
  await expect(button('管理 对话原文检索')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(button('对话原文检索')).toBeFocused();
  await button('对话原文检索').press('Shift+F10');
  await item('置顶').click();
  await expect(page.getByText('置顶', { exact: true })).toBeVisible();
  await button('对话原文检索').click({ button: 'right' });
  await expect(item('取消置顶')).toBeVisible();
  await item('重命名').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel('会话名称').fill('已重命名');
  await page.getByLabel('会话名称').press('Enter');
  await button('已重命名').click({ button: 'right' });
  await item('移至项目').focus();
  await page.keyboard.press('ArrowRight');
  const moves = page.getByRole('menu', { name: '移至项目' });
  const removeFromProject = moves.getByRole('menuitem', { name: '移出当前项目' });
  await expect(moves.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(item('移至项目')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await removeFromProject.click();
  await expect(page.getByText('暂无对话', { exact: true })).toBeVisible();
  await button('已重命名').click({ button: 'right' });
  await item('移至项目').hover();
  await moves.getByRole('menuitem', { name: '临时练习' }).click();
  await expect(page.getByText('暂无对话', { exact: true })).toHaveCount(0);
  await button('已重命名').click({ button: 'right' });
  const downloaded = page.waitForEvent('download');
  await item('导出 Markdown').click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe('conversation.md');
  expect(await readFile(await download.path(), 'utf8')).toContain(
    '# 已重命名\n\n## 我\n\n对话原文检索',
  );
  await page.getByLabel('搜索对话').fill('原文检索');
  await button('已重命名').click({ button: 'right' });
  await item('归档').click();
  await expect(button('已重命名')).toHaveCount(0);
  await button('已归档').click();
  await button('已重命名').click({ button: 'right' });
  await item('恢复对话').click();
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
  await button('已重命名').click({ button: 'right' });
  page.once('dialog', (dialog) => void dialog.dismiss());
  await item('删除').click();
  await expect(button('已重命名')).toBeVisible();
  await button('已重命名').click({ button: 'right' });
  page.once('dialog', (dialog) => void dialog.accept());
  await item('删除').click();
  await expect(button('已重命名')).toHaveCount(0);
});
