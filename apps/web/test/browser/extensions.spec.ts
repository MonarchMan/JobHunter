import { expect, test } from '@playwright/test';
import { writeHeaders } from './request-headers.js';

test('搜索并关闭插件后，旧入口和采集接口都不能使用它', async ({ page, request }) => {
  await page.goto('/extensions');
  await page.getByRole('searchbox', { name: '搜索扩展' }).fill('猎聘');
  await expect(
    page.locator('#extension-detail').getByRole('heading', { name: '猎聘' }),
  ).toBeVisible();
  const toggle = page.getByRole('switch', { name: '启用猎聘' });
  try {
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await page.reload();
    await expect(toggle).not.toBeChecked();
    await page.goto('/sources?channel=platform&provider=liepin');
    await expect(page.getByRole('heading', { name: 'BOSS 直聘', exact: true })).toBeVisible();
    await page.getByRole('combobox', { name: '招聘平台选择' }).click();
    await expect(page.getByRole('option', { name: '猎聘' })).toHaveCount(0);
    const response = await request.post('/api/platforms/liepin', {
      headers: await writeHeaders(request),
      data: {
        idempotencyToken: crypto.randomUUID(),
        command: { action: 'acquire', generation: null, search: { keyword: '研发' } },
      },
    });
    expect(response.status()).toBe(400);
    expect(await response.json()).toMatchObject({ error: { message: '该平台扩展已禁用。' } });
  } finally {
    await page.goto('/extensions');
    if (!(await toggle.isChecked())) await toggle.click();
    await expect(toggle).toBeChecked();
  }
});

/** 已关闭扩展的跨页入口解释隐藏原因，其他空结果和未知标识不套用该提示。 */
test('已关闭插件跳转职位或来源时显示一次警告和返回操作', async ({ page, request }) => {
  const headers = await writeHeaders(request);
  // 启停操作已单独覆盖，进入页面前准备状态，避免准备阶段的变更通知干扰导航。
  const setEnabled = async (enabled: boolean): Promise<void> => {
    for (const id of ['platform.liepin', 'industry.semiconductor']) {
      const response = await request.patch('/api/extensions', { headers, data: { id, enabled } });
      await expect(response).toBeOK();
    }
  };
  const detail = page.locator('#extension-detail');
  const notifications = page.getByRole('region', { name: '通知', exact: true });
  try {
    await setEnabled(false);
    await page.goto('/extensions');
    await page.getByRole('button', { name: /^半导体 行业/ }).click();
    await detail.getByRole('link', { name: /来源.*公司官网/ }).click();
    await expect(notifications).toContainText('「半导体」插件已关闭，相关来源已隐藏。');
    await expect(notifications.locator('[role="status"]')).toHaveCount(1);
    await expect(page).toHaveURL(/\/sources\?industry=semiconductor$/);

    // 扩展变更会刷新来源页，后续请求也必须丢弃用过的提示参数。
    const refresh = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/sources',
    );
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('jobhunter:data-changed', { detail: ['extensions'] }));
    });
    const refreshed = await refresh;
    // 路由刷新返回的是流式响应，收到响应头就能验证状态和地址，无需等待流关闭。
    expect(refreshed.ok()).toBe(true);
    expect(new URL(refreshed.url()).searchParams.has('extension')).toBe(false);
    await notifications.getByRole('link', { name: '返回扩展页' }).click();
    await expect(page).toHaveURL(/\/extensions$/);

    await page.getByRole('button', { name: /^猎聘 招聘平台/ }).click();
    await detail.getByRole('link', { name: /职位.*平台职位/ }).click();
    await expect(notifications).toContainText('「猎聘」插件已关闭，相关职位已隐藏。');
    await expect(notifications.locator('[role="status"]')).toHaveCount(1);
    await expect(page).toHaveURL(/\/jobs\?source=platform&provider=liepin$/);

    for (const href of [
      '/jobs?extension=unknown',
      '/sources?extension=unknown',
      '/jobs?extension=platform.boss',
      '/jobs?q=definitely-no-matching-job',
    ]) {
      await page.goto(href);
      await expect(notifications).toHaveText('');
      await expect.poll(() => new URL(page.url()).searchParams.has('extension')).toBe(false);
    }
  } finally {
    await setEnabled(true);
  }
});
