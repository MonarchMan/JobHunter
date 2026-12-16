import { expect, test } from '@playwright/test';

for (const { scenario, refreshFirst, clear } of [
  { scenario: '先搜索', refreshFirst: false, clear: false },
  { scenario: '刷新期间搜索', refreshFirst: true, clear: false },
  { scenario: '刷新期间清除', refreshFirst: true, clear: true },
]) {
  test(`任务筛选和刷新串行：${scenario}`, async ({ page }) => {
    await page.goto(clear ? '/tasks?range=all&status=failed' : '/tasks?range=all');
    const form = page.getByRole('form', { name: '任务筛选' });
    const search = form.getByRole('button', { name: '搜索', exact: true });
    const results = page.locator('[data-task-section] [data-table-results]').first();
    const rows = results.locator('tbody').first();
    const spinner = (): Promise<string> =>
      rows.evaluate((body) => getComputedStyle(body, '::after').content);
    const icon = await search.locator('svg').innerHTML();
    if (clear) await page.emulateMedia({ reducedMotion: 'reduce' });
    // 1、确认水合，重新开启受浏览器时钟控制的十秒定时器。
    await form.getByRole('button', { name: '暂停自动刷新' }).click();
    if (!clear) {
      await form.getByRole('combobox', { name: '状态' }).click();
      await page.getByRole('option', { name: '失败', exact: true }).click();
    }
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 1000));
    await form.getByRole('button', { name: '恢复自动刷新' }).click();

    const requests: (string | null)[] = [];
    const urls: string[] = [];
    const hold = Promise.withResolvers<undefined>();
    await page.route(
      (url) => url.pathname === '/tasks',
      async (route) => {
        urls.push(route.request().url());
        requests.push(new URL(route.request().url()).searchParams.get('status'));
        if (requests.length === 1) await hold.promise;
        await route.continue();
      },
    );
    try {
      // 2、扣住第一个请求，再提交搜索、重复提交、切回窗口并跨过刷新周期。
      if (clear)
        await page.evaluate(() => {
          document.dispatchEvent(new Event('visibilitychange'));
        });
      else if (refreshFirst) await form.getByRole('button', { name: '立即刷新' }).click();
      else await form.getByRole('button', { name: '搜索', exact: true }).click();
      await expect.poll(() => requests.length).toBe(1);
      if (refreshFirst) {
        await expect(results).toHaveAttribute('aria-busy', String(!clear));
        expect(await spinner()).toBe('none');
      }
      if (clear) await form.getByRole('link', { name: '清除' }).click();
      await form.evaluate((element: HTMLFormElement) => {
        element.requestSubmit();
        element.requestSubmit();
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await expect(search).toBeDisabled();
      expect(await search.locator('svg').innerHTML()).toBe(icon);
      await expect(results).toHaveAttribute('aria-busy', 'true');
      await expect(results.locator('[inert] [data-task-table]')).toHaveCount(1);
      await expect(page.locator('[data-agent-section] [inert]')).toHaveCount(
        refreshFirst && !clear ? 1 : 0,
      );
      expect(await spinner()).toBe('none');
      await page.clock.fastForward(149);
      expect(await spinner()).toBe('none');
      await page.clock.fastForward(1);
      await expect.poll(spinner).toBe('""');
      const animation = await rows.evaluate(
        (body) => getComputedStyle(body, '::after').animationName,
      );
      if (clear) expect(animation).toBe('none');
      else expect(animation).not.toBe('none');
      await page.clock.fastForward(10_001);
      await expect(form.locator('[data-task-refresh] button').first()).toBeDisabled();
      expect(requests).toEqual([refreshFirst && !clear ? null : 'failed']);
    } finally {
      hold.resolve(undefined);
    }
    // 3、刷新先行时恰好补一次搜索；搜索先行时不补刷新。新条件下仍可手动刷新。
    await expect(page).toHaveURL(clear ? /\/tasks$/ : /status=failed/);
    await expect(form.getByRole('combobox', { name: '状态' })).toHaveAttribute(
      'title',
      clear ? '全部' : '失败',
    );
    await expect(form.getByRole('button', { name: '搜索', exact: true })).toBeEnabled();
    await expect(results).toHaveAttribute('aria-busy', 'false');
    await expect(results.locator('[inert]')).toHaveCount(0);
    expect(await spinner()).toBe('none');
    const status = clear ? null : 'failed';
    if (clear) {
      // 清除时 Next 可能先取路由树再取页面数据，两个不同的 RSC 请求不算重复提交。
      expect(requests[0]).toBe('failed');
      expect(requests.slice(1)).toContain(null);
      expect(requests.slice(1).every((value) => value === null)).toBe(true);
      expect(new Set(urls).size).toBe(urls.length);
    } else {
      expect(requests).toEqual(refreshFirst ? [null, 'failed'] : ['failed']);
    }
    const expected = [...requests, status];
    await form.getByRole('button', { name: '立即刷新' }).click();
    await expect.poll(() => requests).toEqual(expected);
    await expect(form.getByRole('button', { name: '立即刷新' })).toBeEnabled();
  });
}

test('无事件流时定时探测在空闲时退避，暂停时不请求，变化时刷新一次', async ({ page }) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'EventSource');
  });
  await page.goto('/tasks?range=all');
  const pause = page.getByRole('button', { name: '暂停自动刷新' });
  await pause.click();
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  let checks = 0;
  let pages = 0;
  let revision = 'first';
  await page.route('**/api/tasks/activity', async (route) => {
    checks++;
    await route.fulfill({ json: { data: { revision, active: false } } });
  });
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/tasks') pages++;
  });
  await page.clock.fastForward(60_000);
  expect(checks).toBe(0);
  await page.getByRole('button', { name: '恢复自动刷新' }).click();
  await page.clock.fastForward(10_000);
  await expect.poll(() => pages).toBe(1);
  await expect(pause).toBeEnabled();
  await expect(page.getByText('刚刚更新')).toBeVisible();
  await page.clock.fastForward(10_000);
  await expect.poll(() => checks).toBe(2);
  await page.clock.fastForward(10_000);
  expect(checks).toBe(2);
  expect(pages).toBe(1);
  revision = 'second';
  await page.clock.fastForward(10_000);
  await expect.poll(() => pages).toBe(2);
});
