import { expect, test } from '@playwright/test';

test('转圈跟随可见数据区，不随旧行滚出，也不悬浮到表格之外', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await page.goto('/tasks?range=all');
  await page.getByRole('button', { name: '暂停自动刷新' }).click();
  // 固定测试几何，不依赖隔离库当天有多少任务。
  await page.addStyleTag({
    content: `
    [data-task-table] table {min-width: 1800px;}
    [data-task-table] tbody tr {height: 120px;}
    html {scroll-behavior: auto !important;}
  `,
  });
  const hold = Promise.withResolvers<undefined>();
  await page.route(
    (url) => url.pathname === '/tasks',
    async (route) => {
      await hold.promise;
      await route.continue();
    },
  );
  const rows = page.locator('[data-task-table] tbody').first();
  // 根据最终 CSS 定位值而不是监听次数断言，旧的固定 top 在页面滚动后会失败。
  const assertCentered = async (): Promise<void> => {
    await expect
      .poll(() =>
        rows.evaluate((body) => {
          const rect = body.getBoundingClientRect();
          const scroll = body.closest<HTMLElement>('[data-task-table]');
          if (!scroll) return Infinity;
          const box = scroll.getBoundingClientRect();
          const left = Math.max(0, rect.left, box.left + scroll.clientLeft);
          const right = Math.min(
            document.documentElement.clientWidth,
            rect.right,
            box.left + scroll.clientLeft + scroll.clientWidth,
          );
          const top = Math.max(0, rect.top, box.top + scroll.clientTop);
          const bottom = Math.min(
            document.documentElement.clientHeight,
            rect.bottom,
            box.top + scroll.clientTop + scroll.clientHeight,
          );
          const style = getComputedStyle(body, '::after');
          if (
            style.content === 'none' ||
            style.visibility !== 'visible' ||
            bottom <= top ||
            right <= left
          )
            return Infinity;
          return Math.max(
            Math.abs(rect.left + parseFloat(style.left) - (left + right) / 2),
            Math.abs(rect.top + parseFloat(style.top) - (top + bottom) / 2),
          );
        }),
      )
      .toBeLessThan(2);
  };
  try {
    await page.getByRole('button', { name: '立即刷新' }).click();
    await rows.evaluate((body) => {
      window.scrollBy(0, body.getBoundingClientRect().top + 350);
    });
    await assertCentered();
    const container = page.locator('[data-task-table]');
    await container.evaluate((element) => {
      element.style.height = '320px';
      element.style.overflow = 'auto';
      window.scrollBy(0, element.getBoundingClientRect().top - 40);
      element.scrollTo(430, 350);
    });
    await expect
      .poll(() => container.evaluate((el) => Math.min(el.scrollLeft, el.scrollTop)))
      .toBeGreaterThan(100);
    await assertCentered();
    await page.setViewportSize({ width: 1100, height: 420 });
    await assertCentered();
    await container.evaluate((el) => {
      window.scrollBy(0, el.getBoundingClientRect().bottom + 30);
    });
    await expect
      .poll(() => rows.evaluate((el) => getComputedStyle(el, '::after').visibility))
      .toBe('hidden');
    await container.evaluate((el) => {
      el.scrollIntoView({ block: 'center' });
    });
    await assertCentered();
  } finally {
    hold.resolve(undefined);
  }
  await expect(page.locator('[data-task-section] [data-table-results]')).toHaveAttribute(
    'aria-busy',
    'false',
  );
});

test('Agent 列表改变每页数量时不遮罩后台任务', async ({ page }) => {
  await page.goto('/tasks?range=all');
  await page.getByRole('button', { name: '暂停自动刷新' }).click();
  await page.getByRole('combobox', { name: 'Agent 运行分页每页数量' }).click();
  const hold = Promise.withResolvers<undefined>();
  await page.route(
    (url) => url.pathname === '/tasks' && url.searchParams.get('agentPageSize') === '10',
    async (route) => {
      await hold.promise;
      await route.continue();
    },
  );
  const agent = page.locator('[data-agent-section] [data-table-results]');
  try {
    await page.getByRole('option', { name: '10 条/页', exact: true }).click();
    await expect(agent).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('[data-task-section] [data-table-results]')).toHaveAttribute(
      'aria-busy',
      'false',
    );
  } finally {
    hold.resolve(undefined);
  }
  await expect(page).toHaveURL(/agentPageSize=10/);
  await expect(agent).toHaveAttribute('aria-busy', 'false');
});

for (const action of ['搜索职位', '刷新职位', '手动刷新用量', '首次读取定价']) {
  test(`${action}使用公共列表遮罩`, async ({ page }) => {
    const pricing = action === '首次读取定价';
    const usage = action === '手动刷新用量';
    const path = usage || pricing ? '/tasks' : '/api/jobs/list';
    const url = pricing
      ? '/tasks?tab=pricing'
      : usage
        ? '/tasks?tab=usage'
        : '/jobs?category=internship';
    const hold = Promise.withResolvers<undefined>();
    if (!pricing) {
      await page.goto(url);
      if (usage) await page.getByRole('button', { name: '暂停自动刷新' }).click();
      else await expect(page.getByRole('form', { name: '职位筛选' })).toBeVisible();
    }
    await page.route(
      (requestUrl) => requestUrl.pathname === (pricing ? '/api/settings/pricing' : path),
      async (route) => {
        await hold.promise;
        await route.continue();
      },
    );
    const results = page.locator('[data-table-results]').first();
    try {
      if (pricing) await page.goto(url, { waitUntil: 'domcontentloaded' });
      else if (action === '搜索职位') {
        await page.getByRole('textbox', { name: '关键词' }).fill('表格加载回归');
        await page.getByRole('button', { name: '搜索', exact: true }).click();
      } else await page.getByRole('button', { name: usage ? '立即刷新' : '刷新职位' }).click();
      await expect(results).toHaveAttribute('aria-busy', 'true');
      if (action === '搜索职位') {
        await expect(page.getByRole('button', { name: '搜索', exact: true })).toBeDisabled();
        await expect(page.getByRole('textbox', { name: '关键词' })).toHaveValue('表格加载回归');
      }
      const body = results.locator('tbody, [data-table-empty]').first();
      await expect
        .poll(() => body.evaluate((element) => getComputedStyle(element, '::after').content))
        .toBe('""');
    } finally {
      hold.resolve(undefined);
    }
    await expect(results).toHaveAttribute('aria-busy', 'false');
    if (action === '搜索职位')
      await expect(page.getByRole('heading', { name: '没有符合条件的职位' })).toBeVisible();
  });
}
