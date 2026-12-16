import { expect, test } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

test('来源面板延迟时先切换目标页签，并保留浏览器历史', async ({ page }) => {
  const tabs = page.getByRole('navigation', { name: '招聘来源分类' });
  const official = tabs.getByRole('link', { name: /官网来源/ });
  const platform = tabs.getByRole('link', { name: /统一招聘平台/ });
  const cards = page.locator('[data-source-list]');
  const platformPicker = page.getByRole('combobox', { name: '招聘平台选择' });
  const origin = '/sources?page=2';
  await page.goto(origin);
  await expect(cards).toBeVisible();

  await page.setExtraHTTPHeaders({ 'x-jobhunter-test-delay-section': 'sources-platform' });
  await platform.click();
  await expect(page.getByRole('status', { name: '正在加载统一招聘平台' })).toBeVisible();
  await expect(platform).toHaveAttribute('aria-current', 'page');
  await expect(cards).toHaveCount(0);
  await expect(platformPicker).toBeVisible();

  await page.setExtraHTTPHeaders({ 'x-jobhunter-test-delay-section': 'sources-official' });
  await official.click();
  await expect(page.getByRole('status', { name: '正在加载官网来源' })).toBeVisible();
  await expect(official).toHaveAttribute('aria-current', 'page');
  await expect(platformPicker).toHaveCount(0);
  await expect(cards).toBeVisible();

  await page.setExtraHTTPHeaders({});
  await page.goBack();
  await expect(page).toHaveURL(/\/sources\?channel=platform$/);
  await expect(platformPicker).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/sources\?page=2$/);
  await expect(cards).toBeVisible();
});

test('记录预热后双向切换的首字节与面板可见时间', async ({ page }, testInfo) => {
  const tabs = page.getByRole('navigation', { name: '招聘来源分类' });
  const cards = page.locator('[data-source-list]');
  const platformPicker = page.getByRole('combobox', { name: '招聘平台选择' });
  // 1、先打开两个面板一次，避免把开发模式首次编译算作切换耗时。
  await page.goto('/sources?channel=platform');
  await expect(platformPicker).toBeVisible();
  await page.goto('/sources');
  await expect(cards).toBeVisible();

  // 本项专测服务端首字节，先使已访问的官网页过期。短期复用由菜单切换用例覆盖。
  await page.clock.setFixedTime(new Date(Date.now() + 6_000));
  const samples: { direction: string; firstByteMs: number; panelVisibleMs: number }[] = [];
  for (const [direction, target, panel] of [
    ['官网 → 平台', /统一招聘平台/, platformPicker],
    ['平台 → 官网', /官网来源/, cards],
  ] as const) {
    const response = page.waitForResponse(
      (candidate) =>
        new URL(candidate.url()).pathname === '/sources' &&
        candidate.request().headers().rsc === '1',
    );
    const start = performance.now();
    await tabs.getByRole('link', { name: target }).click();
    await expect(panel).toBeVisible();
    const panelVisibleMs = Math.round(performance.now() - start);
    const navigation = await response;
    await navigation.finished();
    const { requestStart, responseStart } = navigation.request().timing();
    samples.push({
      direction,
      firstByteMs: Math.round(responseStart - requestStart),
      panelVisibleMs,
    });
  }
  // 2、首字节包含本地请求传输；记录观测值，不将开发夹具耗时设为测试阈值。
  const path = testInfo.outputPath('source-tab-timing.json');
  await writeFile(path, JSON.stringify(samples, null, 2));
  await testInfo.attach('source-tab-timing', {
    path,
    contentType: 'application/json',
  });
});
