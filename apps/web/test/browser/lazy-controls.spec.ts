import { expect, test, type Locator, type Page } from '@playwright/test';

/** 等待服务端表单水合；以下测试单独阻断交互模块，不把整页脚本未执行混入首次打开。 */
async function waitForTrigger(trigger: Locator): Promise<void> {
  await expect
    .poll(() =>
      trigger.evaluate((element) => {
        const key = Object.keys(element).find((name) => name.startsWith('__reactProps$'));
        const props = key ? (Reflect.get(element, key) as { onClick?: unknown }) : undefined;
        return typeof props?.onClick === 'function';
      }),
    )
    .toBe(true);
}

/** 按实现模块而不是散列文件名拦截动态包，验证真实加载边界及慢加载交互。 */
async function watchControls(
  page: Page,
  hold: 'select' | 'filters',
  failFirst = false,
): Promise<{
  requests: { select: number; filters: number };
  release: () => void;
  recover: () => void;
}> {
  const release = Promise.withResolvers<undefined>();
  const requests = { select: 0, filters: 0 };
  let failing = failFirst;
  await page.route('**/_next/static/chunks/*.js', async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    const target = body.includes('function SelectFieldInteraction(')
      ? 'select'
      : body.includes('function JobsFilterForm(')
        ? 'filters'
        : null;
    if (target) {
      requests[target]++;
      if (target === hold) {
        await release.promise;
        // 覆盖构建运行时的自动重试，直到用例明确恢复网络。
        if (failing) {
          await route.abort('failed');
          return;
        }
      }
    }
    await route.fulfill({ response, body });
  });
  return {
    requests,
    release: () => {
      release.resolve(undefined);
    },
    recover: () => {
      failing = false;
    },
  };
}

test('收起的筛选和未操作的下拉不加载实现，筛选慢加载不遮住结果', async ({ page }) => {
  const loading = await watchControls(page, 'filters');
  try {
    await page.goto('/jobs');
    const result = page.getByRole('table', { name: '可投递职位列表' });
    await expect(result).toBeVisible();
    expect(loading.requests).toEqual({ select: 0, filters: 0 });
    const summary = page.getByText('筛选职位', { exact: true });
    await summary.click();
    await expect(page.getByRole('status', { name: '正在加载职位筛选' })).toBeVisible();
    await expect.poll(() => loading.requests.filters).toBeGreaterThan(0);
    await expect(result).toBeVisible();
    loading.release();
    const keyword = page.locator('[data-job-filters]').getByRole('textbox', { name: '关键词' });
    await keyword.fill('尚未提交的关键词');
    await summary.click();
    await expect(keyword).toBeHidden();
    await summary.click();
    await expect(keyword).toHaveValue('尚未提交的关键词');
    expect(loading.requests.select).toBe(0);
  } finally {
    loading.release();
  }
});

for (const action of ['click', 'ArrowDown', 'Enter', 'Space']) {
  test(`公共下拉慢加载时首次 ${action} 不丢失打开请求`, async ({ page }) => {
    const loading = await watchControls(page, 'select');
    try {
      await page.goto('/jobs?status=active');
      const trigger = page.getByRole('combobox', {
        name: '状态',
        exact: true,
        includeHidden: true,
      });
      await waitForTrigger(trigger);
      await expect(trigger).toHaveAttribute('title', '仅在招');
      const before = await trigger.boundingBox();
      expect(loading.requests.select).toBe(0);
      if (action === 'click') await trigger.click();
      else await trigger.press(action);
      await expect(trigger).toHaveAttribute('aria-busy', 'true');
      await expect.poll(() => loading.requests.select).toBeGreaterThan(0);
      loading.release();
      await expect(page.getByRole('option', { name: '仅在招', exact: true })).toBeFocused();
      expect((await trigger.boundingBox())?.width).toBe(before?.width);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await expect(trigger).toBeFocused();
      await expect(trigger).toHaveAttribute('title', '仅待确认');
      await expect(page.locator('[data-job-filters] input[name="status"]')).toHaveValue('stale');
    } finally {
      loading.release();
    }
  });
}

for (const key of ['Escape', 'Tab']) {
  test(`公共下拉等待时 ${key} 取消打开，加载完成不抢回焦点`, async ({ page }) => {
    const loading = await watchControls(page, 'select');
    try {
      await page.goto('/jobs?status=active');
      const trigger = page.getByRole('combobox', {
        name: '状态',
        exact: true,
        includeHidden: true,
      });
      await waitForTrigger(trigger);
      await trigger.press('Enter');
      await expect(trigger).toHaveAttribute('aria-busy', 'true');
      await expect.poll(() => loading.requests.select).toBeGreaterThan(0);
      await page.keyboard.press(key);
      await expect(trigger).toHaveAttribute('aria-busy', 'false');
      const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
      loading.release();
      // 聚焦另一个下拉并打开，证明共享模块已经可用后再检查取消的入口。
      const other = page.getByRole('combobox', { name: '招聘类别', exact: true });
      if (key === 'Escape') await expect(trigger).toBeFocused();
      else expect(focused).not.toBe('状态');
      await other.click();
      await expect(page.getByRole('option', { name: '全部', exact: true })).toBeVisible();
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      await page.keyboard.press('Escape');
      await trigger.click();
      await expect(page.getByRole('option', { name: '仅在招', exact: true })).toBeFocused();
    } finally {
      loading.release();
    }
  });
}

test('公共下拉实现加载失败后保留值并允许原入口重试', async ({ page }) => {
  const loading = await watchControls(page, 'select', true);
  loading.release();
  await page.goto('/jobs?status=active');
  const trigger = page.getByRole('combobox', { name: '状态', exact: true });
  await waitForTrigger(trigger);
  await trigger.click();
  await expect(page.getByRole('alert').filter({ hasText: '下拉选项加载失败' })).toBeVisible();
  await expect(trigger).toHaveAttribute('title', '仅在招');
  loading.recover();
  await trigger.click();
  await expect(page.getByRole('option', { name: '仅在招', exact: true })).toBeFocused();
});
