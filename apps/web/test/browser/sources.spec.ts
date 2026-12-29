import { expect, test, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';
import { writeHeaders } from './request-headers.js';

/** 用公司名定位，不依赖扩展安装后变化的列表顺序或分页。 */
async function company(page: Page, name: string): Promise<Locator> {
  await page.goto(`/sources?q=${encodeURIComponent(name)}`);
  return page.locator('[data-company-source-card]').filter({
    has: page.getByRole('heading', { name, exact: true }),
  });
}

test('行业扩展入口保留多选、跨页搜索和清空条件', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/extensions');
  await page.getByRole('button', { name: /^半导体 行业/ }).click();
  await page
    .locator('#extension-detail')
    .getByRole('link', { name: /来源.*公司官网/ })
    .click();
  const industry = page.getByRole('combobox', { name: '行业' });
  const search = page.getByRole('searchbox', { name: '搜索公司' });
  await expect(industry).toHaveText('半导体');
  await industry.click();
  await page.getByRole('option', { name: '互联网/科技' }).click();
  await expect(industry).toHaveText('已选 2 项');
  await page.keyboard.press('Escape');
  const second = page
    .getByRole('navigation', { name: '招聘来源分页' })
    .getByRole('link', { name: '2', exact: true });
  await second.click();
  await expect(second).toHaveAttribute('aria-current', 'page');
  expect(new URL(page.url()).searchParams.get('industry')).toBe(
    'internet-technology,semiconductor',
  );
  await search.fill('HUAWEI');
  await expect(page).toHaveURL(
    (url) => url.searchParams.get('q') === 'HUAWEI' && url.searchParams.get('page') === '1',
  );
  await expect(page.getByRole('heading', { name: '华为', exact: true })).toBeVisible();
  await page.reload();
  await expect(search).toHaveValue('HUAWEI');
  await expect(industry).toHaveText('已选 2 项');
  await industry.click();
  await page.getByRole('option', { name: '互联网/科技' }).click();
  await expect(page.getByRole('heading', { name: '没有匹配的公司' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^全部同步/ })).toBeDisabled();
  await page.getByRole('option', { name: '全部' }).click();
  await expect(page.getByRole('heading', { name: '华为', exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.has('industry')).toBe(false);
});

test('重复同步复用原任务，查看其他渠道不改变同步渠道', async ({ page, request }) => {
  const card = await company(page, '腾讯');
  const sync = card.getByRole('button', { name: /^立即同步 / });
  const health = card.locator('[data-company-channel-health]');
  await expect(health).toHaveAttribute('data-company-active-channel', 'campus');
  const result = z.object({
    data: z.object({ tasks: z.array(z.object({ taskId: z.uuid() })).nonempty() }),
  });
  /** 比对两次入队返回的任务 ID，避免误用第一次提交尚未消失的通知。 */
  async function submit(): Promise<string[]> {
    const [response] = await Promise.all([
      page.waitForResponse('**/api/source-channels/*/sync'),
      sync.click(),
    ]);
    expect(response.status()).toBe(202);
    await expect(sync).toHaveAttribute('aria-busy', 'false');
    return result.parse(await response.json()).data.tasks.map((task) => task.taskId);
  }
  const ids = await submit();
  try {
    await expect(page.getByRole('region', { name: '通知', exact: true })).toContainText(
      '同步任务已创建',
    );
    expect(await submit()).toEqual(ids);
  } finally {
    const headers = await writeHeaders(request);
    for (const id of ids)
      await expect(await request.post(`/api/tasks/${id}/cancel`, { headers })).toBeOK();
  }
  await card.getByRole('combobox', { name: '腾讯招聘渠道' }).click();
  await page.getByRole('option', { name: '实习', exact: true }).click();
  await expect(card.getByRole('link', { name: '腾讯实习招聘', exact: true })).toBeVisible();
  await expect(health).toHaveAttribute('data-company-active-channel', 'campus');
  await expect(health).toHaveAttribute('data-company-channel-health', 'unknown');
});

test('全部同步汇总部分失败，平台页签独立且可返回官网来源', async ({ page }) => {
  // 保留真实页面的批量调度和部分失败提示，不在共享夹具中创建全目录的任务。
  let submitted = 0;
  await page.route('**/api/source-channels/*/sync', (route) => {
    submitted++;
    return submitted === 1
      ? route.fulfill({ status: 503, json: { error: { message: '渠道暂不可用' } } })
      : route.fulfill({
          status: 202,
          json: { data: { tasks: [{ taskId: crypto.randomUUID() }] } },
        });
  });
  await page.goto('/sources');
  await page.getByRole('button', { name: '全部同步 全部官网来源' }).click();
  const notice = page.getByRole('region', { name: '通知', exact: true });
  await expect(notice).toContainText('部分渠道失败');
  expect(submitted).toBeGreaterThan(1);
  await expect(notice).toContainText(`已创建 ${String(submitted - 1)} 个任务`);
  await page.getByRole('link', { name: /统一招聘平台/ }).click();
  await expect(page.getByRole('combobox', { name: '招聘平台选择' })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: '搜索公司' })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('searchbox', { name: '搜索公司' })).toBeVisible();
});

test('移动端可校验并保存每周同步计划和采集上限，支持恢复默认', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const card = await company(page, '腾讯');
  const trigger = card.getByRole('button', { name: '腾讯渠道设置' });
  const drawer = page.getByRole('dialog', { name: '腾讯 · 渠道设置' });
  const frequency = drawer.getByRole('combobox', { name: '同步频率' });
  const toggle = drawer.getByRole('switch', { name: '定时同步' });
  const save = drawer.getByRole('button', { name: '保存', exact: true });
  const size = drawer.getByRole('spinbutton', { name: '每页职位数' });
  await trigger.click();
  await toggle.click();
  await expect(frequency).toHaveCount(0);
  await toggle.click();
  await frequency.click();
  await drawer.getByRole('option', { name: '每周', exact: true }).click();
  await drawer.getByRole('combobox', { name: '执行星期', exact: true }).click();
  await drawer.getByRole('option', { name: '周三', exact: true }).click();
  await drawer.getByRole('textbox', { name: '执行时间', exact: true }).fill('09:45');
  const originalSize = await size.inputValue();
  await size.fill(String(Number(await size.getAttribute('max')) + 1));
  await expect(size).toHaveAttribute('aria-invalid', 'true');
  await save.click();
  await expect(size).toBeFocused();
  await size.fill('42');
  await save.click();
  await expect(drawer).toHaveCount(0);
  await page.reload();
  await card.getByRole('combobox', { name: '腾讯招聘渠道' }).click();
  await page.getByRole('option', { name: '校招', exact: true }).click();
  await expect(card.getByText('每周三 09:45')).toBeVisible();
  await trigger.click();
  await expect(size).toHaveValue('42');
  await drawer.getByRole('button', { name: '恢复全局同步计划' }).click();
  await drawer.getByRole('button', { name: '恢复默认采集设置' }).click();
  await expect(size).toHaveValue(originalSize);
  await save.click();
  await expect(drawer).toHaveCount(0);
  await expect(card.getByText('每天 03:00')).toBeVisible();
});

test('同渠道来源共用计划，保存失败可继续编辑各自的采集参数', async ({ page }) => {
  const card = await company(page, '滴滴');
  await card.getByRole('combobox', { name: '滴滴招聘渠道' }).click();
  await page.getByRole('option', { name: '校招', exact: true }).click();
  await card.getByRole('button', { name: '下一个物理来源' }).click();
  await card.getByRole('button', { name: '滴滴渠道设置' }).click();
  const drawer = page.getByRole('dialog', { name: '滴滴 · 渠道设置' });
  const source = drawer.getByRole('combobox', { name: '物理来源' });
  const time = drawer.getByRole('textbox', { name: '执行时间' });
  const seconds = drawer.getByRole('spinbutton', { name: '请求间隔' });
  await expect(source).toContainText('滴滴未来精英');
  await time.fill('08:35');
  await seconds.fill('7');
  await source.click();
  await drawer.getByRole('option', { name: '滴滴校园招聘' }).click();
  await expect(time).toHaveValue('08:35');
  await expect(seconds).not.toHaveValue('7');
  await seconds.fill('9');
  await page.route('**/api/sources/settings', (route) =>
    route.fulfill({ status: 503, json: { error: { message: '暂时无法保存' } } }),
  );
  await drawer.getByRole('button', { name: '保存', exact: true }).click();
  await expect(drawer.getByRole('alert')).toHaveText('暂时无法保存');
  await expect(seconds).toHaveValue('9');
  await page.keyboard.press('Escape');
  await drawer.getByRole('button', { name: '继续编辑' }).click();
  await source.click();
  await drawer.getByRole('option', { name: '滴滴未来精英' }).click();
  await expect(seconds).toHaveValue('7');
  await drawer.getByRole('button', { name: '取消' }).click();
  await drawer.getByRole('button', { name: '放弃修改' }).click();
  await expect(drawer).toHaveCount(0);
});
