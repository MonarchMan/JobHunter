import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { z } from 'zod';

/** 跨文档导航后检查真实传输量，避免把已显示图片或 HTTP 304 误判成本地缓存命中。 */
test('切换页面再返回时直接复用插件 Logo', async ({ page }) => {
  const logo = '/plugin-media/platform.liepin';
  const firstLoad = page.waitForResponse((response) => new URL(response.url()).pathname === logo);
  await page.goto('/extensions');
  const first = await firstLoad;
  expect(first.status()).toBe(200);
  await first.finished();
  const hash = createHash('sha256')
    .update(await first.body())
    .digest('hex');
  const hashedLogo = `${logo}?hash=${hash}`;
  expect(new URL(first.url()).search).toBe(`?hash=${hash}`);
  expect(await first.headerValue('cache-control')).toContain('immutable');
  await page.goto('/jobs');
  await page.goto('/extensions');
  const transfer = await page
    .locator(`img[src="${hashedLogo}"]`)
    .first()
    .evaluate(async (image) => {
      const img = image as HTMLImageElement;
      await img.decode();
      const [entry] = performance.getEntriesByName(img.currentSrc) as PerformanceResourceTiming[];
      return { transferred: entry?.transferSize, decoded: entry?.decodedBodySize };
    });
  expect(transfer.decoded).toBeGreaterThan(0);
  expect(transfer.transferred).toBe(0);

  const etag = await first.headerValue('etag');
  if (!etag) throw new Error('插件图片缺少缓存校验标记');
  const revalidated = await page.request.get(logo, { headers: { 'If-None-Match': etag } });
  expect(revalidated.status()).toBe(304);
  expect((await revalidated.body()).byteLength).toBe(0);
  const wrongHash = await page.request.get(`${logo}?hash=${'0'.repeat(64)}`);
  expect(wrongHash.status()).toBe(404);
  expect(wrongHash.headers()['cache-control']).toBe('no-store');
});

/** 验证搜索、空结果与清空后的列表恢复。 */
test('搜索扩展时按名称筛选并显示对应详情', async ({ page }) => {
  await page.goto('/extensions');
  const search = page.getByRole('searchbox', { name: '搜索扩展' });
  const rows = page.getByRole('list', { name: '已安装扩展' }).getByRole('listitem');
  // 外壳可以先完成加载，等扩展目录出现后再记录清空搜索时应恢复的内容和顺序。
  await expect(rows.first()).toBeVisible();
  const initialRows = await rows.allTextContents();
  await search.fill(' boss ');
  await expect(rows).toHaveCount(1);
  await expect(page.locator('#extension-detail h2')).toHaveText('BOSS 直聘');
  await search.fill('半导体');
  await expect(rows).toHaveCount(1);
  await expect(page.locator('#extension-detail h2')).toHaveText('半导体');
  await expect(page.locator('#extension-detail')).toContainText('v0.1.0');
  await expect(page.locator('#extension-detail')).toContainText('中芯国际');
  await expect(page.locator('#extension-detail')).toContainText('长江存储');
  await search.fill('没有这个插件');
  await expect(rows).toHaveCount(0);
  await expect(page.getByText('没有匹配的扩展')).toBeVisible();
  await search.fill('');
  await expect(rows).toHaveText(initialRows);
});

/** 逐个检查内置插件的可读正文，避免切换到较长介绍时停留在上一篇的末尾。 */
test('平台和行业介绍分节展示，切换插件后从顶部阅读', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 540 });
  await page.goto('/extensions');
  const detail = page.locator('#extension-detail');
  const list = page.getByRole('list', { name: '已安装扩展' });
  const names = [
    'BOSS 直聘',
    '智联招聘',
    '前程无忧',
    '猎聘',
    '互联网/科技',
    '半导体',
    '新能源',
    '智能汽车',
    '智能制造',
    '人工智能',
    '具身智能',
    '金融科技',
    '通信',
    '游戏',
    '银行',
    '量化与证券',
  ];
  for (const name of names) {
    await list.getByText(name, { exact: true }).click();
    await expect(detail.locator('h2')).toHaveText(name);
    // 第一节用法之前，应有独立的背景介绍，避免正文只剩操作指南。
    await expect(detail.locator('p + p + h3:first-of-type')).toBeVisible();
    await expect(detail.getByRole('heading', { level: 3 }).nth(1)).toBeVisible();
    await expect(detail.getByRole('listitem').first()).toBeVisible();
    await expect(detail).not.toContainText('## ');
    expect(await detail.evaluate((element) => element.scrollTop)).toBe(0);
    await detail.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(detail.getByRole('heading', { name: '量化与证券' })).toBeVisible();
  expect(await detail.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});

/** 在较矮的桌面视口验证滚轮可以浏览到列表末尾，并保持详情位置。 */
test('扩展列表溢出时可独立滚动', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 360 });
  await page.goto('/extensions');
  const list = page.getByRole('list', { name: '已安装扩展' });
  const last = list.getByRole('listitem').last();
  const heading = page.locator('#extension-detail h2');
  const sidebar = await list.locator('..').boundingBox();
  const title = await page.locator('main > header').boundingBox();
  const menu = await page.getByRole('banner').boundingBox();
  if (!sidebar || !title || !menu) throw new Error('扩展双栏布局不可见');
  expect(sidebar.y).toBeCloseTo(title.y + title.height);
  expect(sidebar.y + sidebar.height).toBeCloseTo(menu.y + menu.height);
  await list.hover();
  const top = await heading.evaluate((el) => el.getBoundingClientRect().top);
  await expect(last).not.toBeInViewport();
  await page.mouse.wheel(0, 1500);
  await expect(last).toBeInViewport();
  expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(await heading.evaluate((el) => el.getBoundingClientRect().top)).toBe(top);
});

/** 使用隔离数据库验证管理页能改变真实采集准入，并保留所选详情与移动端焦点。 */
test('扩展展示 Logo、属性与介绍，并持久化独立启停开关', async ({ page, request, baseURL }) => {
  await page.goto('/extensions');
  const detail = page.locator('#extension-detail');
  const switcher = page.getByRole('switch', { name: '启用猎聘' });
  const liepin = page.getByRole('button', { name: /^猎聘 招聘平台/ });
  await liepin.click();
  await expect(detail.getByRole('heading', { name: '猎聘' })).toBeVisible();
  const tags = detail.locator('h2 + span > small');
  await expect(tags).toHaveText(['v0.1.0', '内置', '招聘平台']);
  await expect(detail.getByText('获取方式')).toBeVisible();
  const facts = detail.locator('dl');
  const paragraphs = detail.locator('p');
  const body = paragraphs.first();
  await expect(body).toContainText('猎聘面向中高端人才招聘');
  await expect(detail.getByRole('heading', { name: '跟进新发布的职位' })).toBeVisible();
  await expect(paragraphs.last()).toContainText('短信验证');
  expect(await facts.evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(
    await body.evaluate((el) => el.getBoundingClientRect().top),
  );
  expect(await facts.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeLessThan(
    await body.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
  );
  for (const img of [liepin.locator('img'), detail.locator('img')]) {
    await expect(img).toHaveAttribute(
      'src',
      /^\/plugin-media\/platform\.liepin\?hash=[a-f0-9]{64}$/u,
    );
    await expect
      .poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
  }
  await switcher.click();
  try {
    await expect(switcher).not.toBeChecked();
    await page.reload();
    await expect(switcher).not.toBeChecked();
    await page.goto('/sources?channel=platform&provider=liepin');
    await expect(page.getByRole('link', { name: /统一招聘平台\s*3/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'BOSS 直聘', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: '猎聘', exact: true })).toHaveCount(0);
    await page.getByRole('combobox', { name: '招聘平台选择' }).click();
    await expect(page.getByRole('option')).toHaveText(['BOSS 直聘', '智联招聘', '前程无忧']);

    const csrf = (await (await request.get('/api/csrf')).json()) as { data: { token: string } };
    const acquisition = await request.post('/api/platforms/liepin', {
      headers: { Origin: baseURL ?? '', 'x-jobhunter-csrf': csrf.data.token },
      data: {
        idempotencyToken: crypto.randomUUID(),
        command: { action: 'acquire', generation: null, search: { keyword: '研发' } },
      },
    });
    expect(acquisition.status()).toBe(400);
    expect(await acquisition.json()).toMatchObject({ error: { message: '该平台扩展已禁用。' } });
  } finally {
    await page.goto('/extensions');
    if (!(await switcher.isChecked())) await switcher.click();
    await expect(switcher).toBeChecked();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const fallback = page.getByRole('button', { name: '测试 行业', exact: true });
  await expect(fallback.locator('svg')).toBeVisible();
  await fallback.click();
  await expect(detail.getByRole('heading', { name: '测试' })).toBeVisible();
  await expect(tags).toHaveText(['v0.1.0', '内置', '行业']);
  await expect(detail.locator('svg[aria-hidden="true"]').last()).toBeVisible();
  await detail.getByRole('button', { name: '扩展列表' }).click();
  await expect(fallback).toBeFocused();
});

/** 已关闭扩展的跨页入口解释隐藏原因，其他空结果和未知标识不套用该提示。 */
test('已关闭插件跳转职位或来源时显示一次警告和返回操作', async ({ page }) => {
  await page.goto('/extensions');
  const detail = page.locator('#extension-detail');
  const liepin = page.getByRole('button', { name: /^猎聘 招聘平台/ });
  const semiconductor = page.getByRole('button', { name: /^半导体 行业/ });
  const liepinSwitch = page.getByRole('switch', { name: '启用猎聘', exact: true });
  const semiconductorSwitch = page.getByRole('switch', { name: '启用半导体', exact: true });
  const notifications = page.getByRole('region', { name: '通知', exact: true });
  await liepin.click();
  await liepinSwitch.click();
  await expect(liepinSwitch).not.toBeChecked();
  await semiconductor.click();
  await semiconductorSwitch.click();
  await expect(semiconductorSwitch).not.toBeChecked();
  try {
    await liepin.click();
    await detail.getByRole('link', { name: /职位.*平台职位/ }).click();
    await expect(notifications).toContainText('「猎聘」插件已关闭，相关职位已隐藏。');
    await expect(notifications.locator('[role="status"]')).toHaveCount(1);
    await expect(page).toHaveURL(/\/jobs\?source=platform&provider=liepin$/);
    await notifications.getByRole('link', { name: '返回扩展页' }).click();
    await expect(page).toHaveURL(/\/extensions$/);

    await semiconductor.click();
    await detail.getByRole('link', { name: /来源.*公司官网/ }).click();
    await expect(notifications).toContainText('「半导体」插件已关闭，相关来源已隐藏。');
    await expect(notifications.locator('[role="status"]')).toHaveCount(1);
    await expect(page).toHaveURL(/\/sources\?industry=semiconductor$/);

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
    await page.goto('/extensions');
    for (const toggle of [liepinSwitch, semiconductorSwitch]) {
      if (!(await toggle.isChecked())) await toggle.click();
      await expect(toggle).toBeChecked();
    }
  }
});

/** 全部停用不移除标签，启用任一平台后按清单恢复默认选择。 */
test('统一招聘平台全部停用时提示不可用，重新启用后恢复', async ({ page, request, baseURL }) => {
  // 夹具没有后台执行者。记录已连接平台的原任务，恢复插件时只清理本例产生的断开任务。
  const readTask = async (provider: string): Promise<{ id: string; status: string } | null> => {
    const response = await request.get(`/api/platforms/${provider}`);
    return z
      .object({
        data: z.object({ task: z.object({ id: z.uuid(), status: z.string() }).nullable() }),
      })
      .parse(await response.json()).data.task;
  };
  const previous = new Map<string, string | undefined>();
  for (const provider of ['boss', 'zhilian'])
    previous.set(provider, (await readTask(provider))?.id);
  await page.goto('/extensions');
  const switches = ['BOSS 直聘', '智联招聘', '前程无忧', '猎聘'].map((name) =>
    page.getByRole('switch', { name: `启用${name}`, exact: true }),
  );
  try {
    for (const toggle of switches) {
      await expect(toggle).toBeChecked();
      await toggle.click();
      await expect(toggle).not.toBeChecked();
    }
    await page.goto('/sources');
    const platformTab = page.getByRole('link', { name: /统一招聘平台\s*0/ });
    await platformTab.click();
    await expect(platformTab).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { name: '统一招聘平台不可用' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: '招聘平台选择' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '获取职位', exact: true })).toHaveCount(0);
    await page.getByRole('link', { name: '去启用平台插件' }).click();

    const liepin = page.getByRole('switch', { name: '启用猎聘', exact: true });
    await liepin.click();
    await expect(liepin).toBeChecked();
    await page.goto('/sources?channel=platform');
    await expect(page.getByRole('link', { name: /统一招聘平台\s*1/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: '猎聘', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: '统一招聘平台不可用' })).toHaveCount(0);
  } finally {
    await page.goto('/extensions');
    for (const toggle of switches) {
      if (!(await toggle.isChecked())) await toggle.click();
      await expect(toggle).toBeChecked();
    }
    const csrf = z
      .object({ data: z.object({ token: z.string() }) })
      .parse(await (await request.get('/api/csrf')).json());
    for (const [provider, id] of previous) {
      const task = await readTask(provider);
      if (task?.status !== 'pending' || task.id === id) continue;
      const response = await request.post(`/api/tasks/${task.id}/cancel`, {
        headers: { Origin: baseURL ?? '', 'x-jobhunter-csrf': csrf.data.token },
      });
      expect(response.ok()).toBe(true);
    }
  }
});
