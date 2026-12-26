import { expect, test } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import type { WebBossSnapshot } from '@jobhunter/recruitment/platform-application/web-platforms';

/** 日常入口使用本地状态替身；不连接用户浏览器，也不访问招聘网站。 */
for (const provider of ['boss', 'zhilian', '51job', 'liepin']) {
  test(`${provider} 释放本轮窗口后沿用同页授权，手动获取下一轮`, async ({ page }) => {
    let state: WebBossSnapshot = {
      connection: null,
      batch: null,
      saved: {},
      task: null,
      profileSearch: { keywords: ['后端开发工程师', '算法工程师'], error: null },
    };
    const commands: unknown[] = [];
    await page.route(`**/api/platforms/${provider}`, async (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { data: state } });
      const body = route.request().postDataJSON() as { command: unknown };
      commands.push(body.command);
      state = {
        ...state,
        connection: { generation: 2, status: 'connected' },
        task: {
          id: `daily-${String(commands.length)}`,
          status: 'running',
          error: null,
          progress: {
            stage: 'list',
            total: null,
            processed: 0,
            saved: 0,
            skipped: 0,
            failure: null,
          },
        },
      };
      return route.fulfill({ status: 202, json: { data: { taskId: state.task?.id } } });
    });
    // 1、进入和筛选只读本地数据；高级参数默认不可见。
    await page.goto(`/jobs?source=platform&provider=${provider}&q=existing-filter`);
    await expect(page.getByRole('button', { name: '获取职位' })).toHaveCount(0);
    await page.goto(`/sources?channel=platform&provider=${provider}`);
    await expect(
      page.locator(`header img[src^="/plugin-media/platform.${provider}?hash="]`),
    ).toBeVisible();
    await expect(page.getByLabel('调试描述文件绝对路径')).not.toBeVisible();
    await expect(page.getByLabel('目标标签页 ID')).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: '选择平台页面' })).toHaveCount(0);
    await expect(page.getByText(/创建平台专用页/)).toBeVisible();
    await expect(page.getByRole('button', { name: '获取职位', exact: true })).toBeDisabled();
    expect(commands).toEqual([]);
    await expect(page.getByText('后端开发工程师', { exact: true })).toBeVisible();
    await expect(page.getByLabel('搜索关键词')).toHaveCount(0);
    await page.getByRole('checkbox', { name: /允许自动连接/ }).check();
    await page.getByRole('button', { name: '获取职位', exact: true }).click();
    await expect(page.getByRole('button', { name: '获取职位', exact: true })).toBeDisabled();
    await expect
      .poll(() => commands)
      .toEqual([{ action: 'acquire', generation: null, profileSearch: true }]);
    // 2、完成后只刷新本地结果，下一次点击均携带当前代次，翻页或重开由 Worker 决定。
    const hasMore = provider !== 'zhilian';
    state = {
      ...state,
      connection: { generation: 2, status: 'disconnected' },
      batch: {
        status: 'available',
        generation: 2,
        candidates: [],
        savedCount: 2,
        hasMore,
        searchKeywords: ['后端开发工程师', '算法工程师'],
        searchBatches: [
          { keyword: '后端开发工程师', count: 2, hasMore },
          { keyword: '算法工程师', count: 1, hasMore: false },
        ],
      },
      task: {
        id: 'daily-1',
        status: 'succeeded',
        error: null,
        progress: {
          stage: 'complete',
          total: 2,
          processed: 2,
          saved: 2,
          skipped: 0,
          failure: null,
        },
      },
    };
    await expect(
      page
        .locator('dl div')
        .filter({ has: page.getByText('已处理', { exact: true }) })
        .locator('dd'),
    ).toContainText('/ 2', { timeout: 10000 });
    await expect(page.getByText('本轮完成', { exact: true })).toBeVisible();
    await expect(page.getByText('本轮已到末页')).toHaveCount(hasMore ? 0 : 1);
    await expect(page.getByRole('checkbox', { name: /允许自动连接/ })).toBeChecked();
    await expect(page.getByRole('button', { name: '获取职位', exact: true })).toBeEnabled();
    await expect(page.getByText('按意向岗位查看上次结果', { exact: true })).toHaveCount(0);
    await expect(page).toHaveURL(`/sources?channel=platform&provider=${provider}`);
    expect(commands).toHaveLength(1);
    await page.getByRole('button', { name: '获取职位', exact: true }).click();
    await expect
      .poll(() => commands[1])
      .toEqual({ action: 'acquire', generation: 2, profileSearch: true });
  });
}

test('连接失败可原地重试，不选择已有页面，窄屏键盘可操作', async ({ page }) => {
  let state: WebBossSnapshot = { connection: null, batch: null, saved: {}, task: null };
  const commands: unknown[] = [];
  await page.route('**/api/platforms/boss', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { data: state } });
    commands.push((route.request().postDataJSON() as { command: unknown }).command);
    state = {
      connection: { generation: 3, status: 'unavailable' },
      batch: null,
      saved: {},
      task: {
        id: 'missing-browser',
        status: 'failed',
        error: '未找到 Chrome 调试连接。请在本机 Chrome 启用远程调试。',
        progress: {
          stage: 'connect',
          total: null,
          processed: 0,
          saved: 0,
          skipped: 0,
          failure: {
            category: 'session_unavailable',
            reason: 'browser_not_found',
            businessCode: null,
          },
        },
      },
    };
    return route.fulfill({ status: 202, json: { data: { taskId: 'missing-browser' } } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/sources?channel=platform&provider=boss');
  await page.getByRole('checkbox', { name: /允许自动连接/ }).check();
  await page.getByRole('button', { name: '获取职位', exact: true }).click();
  await expect(page.getByText(/Chrome 调试(?:连接|端口文件)/)).toBeVisible({
    timeout: 10000,
  });
  await expect(page.getByRole('combobox', { name: '选择平台页面' })).toHaveCount(0);
  await page.getByRole('button', { name: '获取职位', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect
    .poll(() => commands[1])
    .toEqual({ action: 'acquire', generation: 3, profileSearch: true });
  state = {
    ...state,
    targets: [],
    task: {
      id: 'missing-browser',
      status: 'failed',
      error: '未找到 Chrome 调试连接。请在本机 Chrome 启用远程调试。',
      progress: {
        stage: 'connect',
        total: null,
        processed: 0,
        saved: 0,
        skipped: 0,
        failure: {
          category: 'session_unavailable',
          reason: 'browser_not_found',
          businessCode: null,
        },
      },
    },
  };
  await expect(page.getByText(/Chrome 调试(?:连接|端口文件)/)).toBeVisible({
    timeout: 10000,
  });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/platform-daily-mobile.png', fullPage: true });
  expect(commands).toHaveLength(2);
});
