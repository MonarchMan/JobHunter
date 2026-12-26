import { expect, test, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';
import type { WebPlatformSnapshot } from '@jobhunter/recruitment/platform-application/web-platforms';
import { writeHeaders } from './request-headers.js';

const providers = ['boss', '51job', 'liepin', 'zhilian'];
const portFile = '/fixture/DevToolsActivePort';
const empty = { connection: null, batch: null, task: null };
const accepted = { status: 202, json: { data: { taskId: 'task' } } };

test('跨平台共用令牌时仅同平台复用任务，拒绝越权和凭据', async ({ request }) => {
  const headers = await writeHeaders(request);
  const idempotencyToken = crypto.randomUUID();
  const published = z.object({ data: z.object({ taskId: z.uuid(), kind: z.string() }) });
  const ids = new Set<string>();
  for (const provider of providers) {
    const url = `/api/platforms/${provider}`;
    const command = {
      action: 'connect',
      portFile,
      ...(provider === 'liepin' ? { search: { keyword: '研发' } } : { targetId: 'fixture' }),
    };
    const data = { command, idempotencyToken };
    expect((await request.post(url, { data })).status()).toBe(403);
    const invalid = { ...data, command: { ...command, cookie: 'forbidden' } };
    expect((await request.post(url, { headers, data: invalid })).status()).toBe(400);

    const first = await request.post(url, { headers, data });
    expect(first.status()).toBe(202);
    const task = published.parse(await first.json()).data;
    expect(task.kind).toBe('enqueued');
    try {
      const repeated = await request.post(url, { headers, data });
      expect(published.parse(await repeated.json()).data).toEqual({ ...task, kind: 'idempotent' });
      const snapshot = await request.get(url);
      expect(await snapshot.json()).toMatchObject({ data: { task: { id: task.taskId } } });
      expect(await snapshot.text()).not.toContain(portFile);
      ids.add(task.taskId);
    } finally {
      // 隔离服务不运行采集执行器，及时撤下本例创建的连接任务。
      await expect(await request.post(`/api/tasks/${task.taskId}/cancel`, { headers })).toBeOK();
    }
  }
  expect(ids.size).toBe(providers.length);
});

/** 只模拟本地平台接口，不连接用户的浏览器或招聘网站。 */
async function platform(
  page: Page,
  provider: string,
  initial: WebPlatformSnapshot,
): Promise<{
  state: { current: WebPlatformSnapshot };
  commands: unknown[];
  consent: Locator;
  acquire: Locator;
}> {
  const state = { current: initial };
  const commands: unknown[] = [];
  await page.route(`**/api/platforms/${provider}`, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { data: state.current } });
    commands.push(route.request().postDataJSON());
    return route.fulfill(accepted);
  });
  const snapshot = page.waitForResponse(`**/api/platforms/${provider}`);
  await page.goto(`/sources?channel=platform&provider=${provider}`);
  await snapshot;
  const consent = page.getByRole('checkbox', { name: /允许自动连接/ });
  const acquire = page.getByRole('button', { name: '获取职位', exact: true });
  return { state, commands, consent, acquire };
}

for (const provider of providers) {
  test(`${provider} 明确授权后才连接，以资料意向采集并轮询至完成`, async ({ page }) => {
    await page.clock.install();
    const { state, commands, consent, acquire } = await platform(page, provider, {
      ...empty,
      profileSearch: { keywords: ['后端开发工程师'], error: null },
    });
    await expect(page.getByText('后端开发工程师', { exact: true })).toBeVisible();
    await expect(acquire).toBeDisabled();
    await consent.check();
    expect(commands).toEqual([]);
    const counts = { total: 2, processed: 0, saved: 0, skipped: 0, failure: null };
    state.current = {
      connection: { generation: 2, status: 'connected' },
      batch: null,
      task: { id: 'task', status: 'running', error: null, progress: { ...counts, stage: 'list' } },
    };
    await acquire.click();
    await expect(page.getByText('读取列表', { exact: true })).toBeVisible();
    await expect(acquire).toBeDisabled();
    state.current = {
      connection: { generation: 2, status: 'disconnected' },
      batch: { generation: 2, status: 'available', savedCount: 2, hasMore: false },
      task: {
        id: 'task',
        status: 'succeeded',
        error: null,
        progress: { ...counts, stage: 'complete', processed: 2, saved: 2 },
      },
    };
    await page.clock.fastForward(3000);
    await expect(page.getByText('本轮完成', { exact: true })).toBeVisible();
    await expect(page.getByText('本轮已到末页')).toBeVisible();
    const jobs = page.getByRole('link', { name: '查看平台职位' });
    const href = new URL((await jobs.getAttribute('href')) ?? '', page.url());
    expect(Object.fromEntries(href.searchParams)).toMatchObject({ source: 'platform', provider });
    await expect(consent).toBeChecked();
    expect(commands).toHaveLength(1);
    await acquire.click();
    // 窗口已释放，下一轮由用户主动发起，只传代次和授权。
    await expect
      .poll(() => commands)
      .toEqual(
        [null, 2].map((generation) => ({
          command: { action: 'acquire', generation, profileSearch: true },
          idempotencyToken: expect.any(String),
        })),
      );
  });
}

test('高级连接拒绝相对路径，首次请求结果未知时确认复用令牌', async ({ page }) => {
  const commands: unknown[] = [];
  await page.route('**/api/platforms/liepin', (route) => {
    if (route.request().method() === 'GET') {
      const data =
        commands.length < 2
          ? empty
          : { ...empty, connection: { generation: 2, status: 'connected' } };
      return route.fulfill({ json: { data } });
    }
    commands.push(route.request().postDataJSON());
    return commands.length === 1 ? route.abort() : route.fulfill(accepted);
  });
  await page.goto('/sources?channel=platform&provider=liepin');
  await page.getByText('高级连接设置', { exact: true }).click();
  const path = page.getByLabel('调试描述文件绝对路径');
  const submit = page.getByRole('button', { name: '连接浏览器' });
  await expect(submit).toBeDisabled();
  await page.getByRole('checkbox', { name: /允许自动连接/ }).check();
  await path.fill('relative');
  await submit.click();
  await expect(path).toBeFocused();
  await expect(page.getByText(/绝对文件路径/)).toBeVisible();
  await path.fill(portFile);
  await submit.click();
  await page.getByRole('button', { name: '确认上次提交' }).press('Enter');
  await expect(page.getByRole('button', { name: '重新连接', exact: true })).toBeVisible();
  expect(commands).toHaveLength(2);
  expect(commands[0]).toEqual({
    command: { action: 'connect', portFile, profileSearch: true },
    idempotencyToken: expect.any(String),
  });
  expect(commands[1]).toEqual(commands[0]);
});

test('平台限流后须手动确认解除，按原任务断点恢复', async ({ page }) => {
  const taskId = '018f0000-0000-7000-8000-000000000911';
  const { state, commands, consent, acquire } = await platform(page, 'liepin', {
    connection: { generation: 7, status: 'disconnected' },
    batch: null,
    task: { id: taskId, status: 'failed', error: null },
    resume: { taskId, batchNumber: 3, batchLimit: 10, restriction: 'rate_limited' },
  });
  await expect(page.getByText('第 3 批中断（共 10 批）')).toBeVisible();
  const resume = page.getByRole('button', { name: '从断点恢复' });
  await consent.check();
  await expect(resume).toBeDisabled();
  await expect(acquire).toBeDisabled();
  await page.getByRole('checkbox', { name: '我已确认平台解除限流' }).check();
  expect(commands).toEqual([]);
  state.current = { ...empty, task: { id: 'task', status: 'running', error: null } };
  await resume.click();
  await expect(resume).toHaveCount(0);
  await expect(acquire).toBeDisabled();
  expect(commands).toMatchObject([
    {
      command: {
        action: 'acquire',
        generation: 7,
        profileSearch: true,
        reconnect: true,
        resumeFromTaskId: taskId,
      },
    },
  ]);
});

/** 用页面恢复可见的真实刷新入口同步本地状态，避免等待空闲轮询退避。 */
async function setPlatformVisible(page: Page, visible: boolean): Promise<void> {
  await page.evaluate((shown) => {
    Object.defineProperties(document, {
      hidden: { configurable: true, value: !shown },
      visibilityState: { configurable: true, value: shown ? 'visible' : 'hidden' },
    });
    document.dispatchEvent(new Event('visibilitychange'));
  }, visible);
}

test('后台打开平台职位不记录浏览，显示后仅记一次，失败可手动重试', async ({ page }) => {
  await page.clock.install();
  await page.goto('/jobs?source=platform&provider=boss');
  const detail = page.getByRole('link', { name: '查看职位详情：BOSS 平台工程师 11' });
  const href = await detail.getAttribute('href');
  if (!href) throw new Error('Missing platform job detail URL');
  const path = new URL(href, page.url()).pathname;
  const view = `**/api${path}/view`;
  await page.addInitScript(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
  });
  let requests = 0;
  await page.route(view, async (route) => {
    requests++;
    if (requests === 1) await route.fulfill({ status: 503 });
    else await route.continue();
  });
  await page.goto(path);
  await expect(page.getByRole('heading', { name: '职位描述' })).toBeVisible();
  // 1、页面已挂载但仍隐藏，不得把预先打开的后台页计为交互。
  await page.clock.runFor(1000);
  expect(requests).toBe(0);
  await setPlatformVisible(page, true);
  await expect(page.getByText('浏览记录未保存', { exact: false })).toBeVisible();
  expect(requests).toBe(1);
  await setPlatformVisible(page, true);
  await page.clock.runFor(1000);
  expect(requests).toBe(1);
  // 2、失败仅提供显式重试；保留职位内容和键盘可访问性。
  const [retry] = await Promise.all([
    page.waitForResponse(view),
    page.getByRole('button', { name: '重试记录浏览' }).press('Enter'),
  ]);
  expect(retry.status()).toBe(200);
  expect(await retry.json()).toEqual({ data: { updated: true } });
  await expect.poll(() => requests).toBe(2);
  await expect(page.getByText('浏览记录未保存', { exact: false })).toHaveCount(0);
});
