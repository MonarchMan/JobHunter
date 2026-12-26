import { expect, test } from '@playwright/test';
import { z } from 'zod';

test('单次及批量评分任务链接原职位和资料版本', async ({ page }) => {
  await page.goto('/jobs');
  const csrf = z
    .object({ data: z.object({ token: z.string() }) })
    .parse(await (await page.request.get('/api/csrf')).json()).data.token;
  const headers = { Origin: new URL(page.url()).origin, 'x-jobhunter-csrf': csrf };
  const profile = '018f0000-0000-7000-8000-000000000602';
  const job = '018f0000-0000-7000-8000-000000000401';
  const resultSchema = z.object({ task: z.object({ id: z.string() }) });
  const single = await page.request.post(`/api/jobs/${job}/match`, {
    headers,
    data: {
      profileVersionId: profile,
      idempotencyToken: 'business-navigation-single',
      mode: 'rules',
    },
  });
  expect(single.status()).toBe(202);
  const singleId = z.object({ data: resultSchema }).parse(await single.json()).data.task.id;
  await page.goto(`/tasks?range=all&q=${singleId}&task=${singleId}`);
  const dialog = page.getByRole('dialog', { name: '任务详情' });
  await dialog.getByRole('link', { name: '查看职位详情' }).click();
  await expect(page.getByRole('heading', { name: '职位描述' })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(`/jobs/${job}`);
  expect(new URL(page.url()).searchParams.get('profile')).toBe(profile);
  await page.getByRole('link', { name: '← 返回上一页' }).click();
  await expect(dialog).toBeVisible();
  const batch = await page.request.post('/api/jobs/match', {
    headers,
    data: {
      jobIds: [job, '018f0000-0000-7000-8000-000000000402'],
      profileVersionId: profile,
      idempotencyToken: 'business-navigation-batch',
      mode: 'rules',
    },
  });
  expect(batch.status()).toBe(202);
  const batchId = z.object({ data: z.array(resultSchema).nonempty() }).parse(await batch.json())
    .data[0]?.task.id;
  if (!batchId) throw new Error('Missing batch task');
  await page.goto(`/tasks?range=all&q=${batchId}&task=${batchId}`);
  const jobsLink = dialog.getByRole('link', { name: '职位', exact: true });
  await expect(jobsLink).toBeVisible();
  await expect(dialog.getByRole('link', { name: '查看本次评分职位' })).toHaveCount(0);
  const actionBar = jobsLink.locator('..');
  await expect(actionBar).toHaveCSS('justify-content', 'center');
  await expect(actionBar.getByRole('button', { name: `取消任务 ${batchId}` })).toBeVisible();
  await jobsLink.click();
  await expect(page.getByText('共 2 个职位', { exact: false })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('taskId')).toBe(batchId);
  expect(new URL(page.url()).searchParams.get('profile')).toBe(profile);
});

test('未定价请求定位模型报价并恢复原 Agent 详情', async ({ page }) => {
  await page.route('**/api/agent-runs/*', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { data: { billingCalls: Record<string, unknown>[] } };
    body.data.billingCalls = [
      {
        ...body.data.billingCalls[0],
        model: 'unknown-cost-fixture',
        provider: 'api.deepseek.com',
        totalCostMicros: null,
        precision: 'unpriced',
        inputTokens: 100,
      },
    ];
    await route.fulfill({ response, json: body });
  });
  await page.goto('/tasks?range=all&agentPageSize=10');
  await page.getByRole('button', { name: '职位分析', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Agent 运行详情' });
  await dialog.getByRole('link', { name: '未定价', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: '搜索供应商或模型' })).toHaveValue(
    'api.deepseek.com unknown-cost-fixture',
  );
  await page.getByRole('link', { name: '← 返回上一页' }).click();
  await expect(dialog.getByRole('link', { name: '未定价', exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('range')).toBe('all');
  expect(new URL(page.url()).searchParams.get('agentPageSize')).toBe('10');
  // 返回时可能复用已有详情，等待后台刷新的拦截完成再销毁请求上下文。
  await page.unrouteAll({ behavior: 'wait' });
});

test('官网来源卡片跳转公司职位，返回后恢复公司搜索', async ({ page }) => {
  await page.goto('/sources?q=腾讯校招&page=1&pageSize=9&pageRows=3');
  const card = page.locator('[data-company-source-card]');
  await expect(card).toHaveCount(1);
  await card.getByRole('link', { name: '职位', exact: true }).click();
  await expect(page.getByRole('heading', { name: '职位列表' })).toBeVisible();
  const query = new URL(page.url()).searchParams;
  expect(query.get('company')).toBe('腾讯校招');
  expect(query.get('category')).toBe('all');
  await page.getByRole('link', { name: '← 返回上一页' }).click();
  await expect(page.getByRole('searchbox', { name: '搜索公司' })).toHaveValue('腾讯校招');
  await expect(card).toHaveCount(1);
  await card.getByRole('link', { name: '任务', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '任务详情' })).toBeVisible();
  await page
    .getByRole('dialog', { name: '任务详情' })
    .getByRole('button', { name: '关闭' })
    .click();
  await page.getByRole('link', { name: '← 返回上一页' }).click();
  await expect(page.getByRole('searchbox', { name: '搜索公司' })).toHaveValue('腾讯校招');
  await card.getByRole('combobox', { name: '腾讯校招招聘渠道' }).click();
  await page.getByRole('option', { name: '校招', exact: true }).click();
  await card.getByRole('link', { name: '职位', exact: true }).click();
  await expect(page.getByRole('heading', { name: '职位列表' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('category')).toBe('campus');
  expect(new URL(page.url()).searchParams.get('sourceSlug')).toBe('browser-fixture-tencent-campus');
  await page.getByRole('link', { name: '← 返回上一页' }).click();
  await expect(card.getByRole('combobox', { name: '腾讯校招招聘渠道' })).toContainText('校招');
});

test('官网同步详情定位来源职位并恢复原任务筛选和分页', async ({ page }) => {
  const original = '/tasks?range=all&type=source.sync&status=succeeded&taskPageSize=10&agentPage=2';
  await page.goto(original);
  const task = page.getByRole('button', { name: '来源同步', exact: true });
  await task.click();
  const dialog = page.getByRole('dialog', { name: '任务详情' });
  const syncHeading = dialog.getByRole('heading', { name: '官网同步信息', exact: true });
  const syncLink = syncHeading.getByRole('link', { name: '官网同步信息', exact: true });
  await expect(syncLink).toBeVisible();
  await expect(dialog.getByRole('link', { name: '查看职位', exact: true })).toHaveCount(0);
  await syncLink.click();
  await expect(page.getByRole('heading', { name: '职位列表' })).toBeVisible();
  const search = new URL(page.url()).searchParams;
  expect(search.get('source')).toBe('official');
  expect(search.get('company')).toBe('腾讯校招');
  expect(search.get('category')).toBe('campus');
  expect(search.get('sourceSlug')).toBe('browser-fixture-tencent-campus');
  await page.getByRole('link', { name: '← 返回上一页' }).click();
  await expect(dialog).toBeVisible();
  const restored = new URL(page.url()).searchParams;
  for (const [name, value] of new URL(original, page.url()).searchParams) {
    expect(restored.get(name)).toBe(value);
  }
  await dialog.getByRole('button', { name: '关闭' }).click();
  await expect(dialog).toHaveCount(0);
  expect(new URL(page.url()).searchParams.has('task')).toBe(false);
});

test('平台采集结果按任务筛选，详情往返保留职位页码和来源任务', async ({ page }) => {
  await page.goto('/sources?channel=platform&provider=boss');
  await page.getByRole('link', { name: '查看任务', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '任务详情' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('link', { name: '查看本次采集职位' }).click();
  await expect(page.getByText('本次任务职位', { exact: false })).toBeVisible();
  await expect(page.getByText('共 11 个职位', { exact: false })).toBeVisible();
  const jobUrl = new URL(page.url());
  expect(jobUrl.searchParams.get('provider')).toBe('boss');
  expect(jobUrl.searchParams.get('taskId')).toBeTruthy();
  await expect(page.getByRole('link', { name: '智联 平台工程师 1', exact: true })).toHaveCount(0);
  await page.getByRole('navigation', { name: '职位分页' }).getByRole('combobox').click();
  await page.getByRole('option', { name: '10 条/页', exact: true }).click();
  await page
    .getByRole('navigation', { name: '职位分页' })
    .getByRole('link', { name: '2', exact: true })
    .click();
  const pageTwo = page.url();
  await page
    .getByRole('link', { name: /查看职位详情：BOSS/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: '职位描述' })).toBeVisible();
  await page.getByRole('link', { name: '← 返回职位列表' }).click();
  await expect(page).toHaveURL(pageTwo);
  await page.getByRole('link', { name: '← 返回上一页' }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '关闭' }).click();
  await page.getByRole('link', { name: '← 返回上一页' }).click();
  await expect(page).toHaveURL(/\/sources\?channel=platform&provider=boss$/u);
});

test('日程定位应聘进展，面试准备携带公司岗位并恢复日程', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '展开招聘日程' }).click();
  const calendar = page.getByRole('dialog', { name: '招聘日程' });
  await calendar.getByRole('button').filter({ hasText: '技术一面' }).click();
  await calendar.getByRole('link', { name: '查看应聘进展' }).click();
  await expect(page.getByRole('heading', { name: '应聘进展' }).last()).toBeVisible();
  const applicationId = new URL(page.url()).searchParams.get('application');
  expect(applicationId).toBeTruthy();
  const application = page.locator('details[open]').filter({ hasText: 'AI 应用工程师' });
  await expect(application).toBeVisible();
  await application.getByRole('link', { name: '面试准备' }).click();
  await expect(page.getByRole('textbox', { name: '目标岗位' })).toHaveValue('AI 应用工程师');
  const research = new URL(page.url()).searchParams;
  expect(research.get('company')).toBe('未来科技');
  expect(research.get('role')).toBe('AI 应用工程师');
  await page.getByRole('link', { name: '← 返回上一页' }).click();
  await expect(application).toBeVisible();
  expect(new URL(page.url()).searchParams.get('application')).toBe(applicationId);
  await page.getByRole('link', { name: '← 返回上一页' }).click();
  await expect(calendar).toBeVisible();
  await expect(calendar.getByText('未来科技 · AI 应用工程师')).toBeVisible();
});
