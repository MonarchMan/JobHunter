import { z } from 'zod';
import { expect, test } from '@playwright/test';
import { expectQuery } from './table-actions.js';

test('关键词筛选保留官网投递入口和详情返回条件', async ({ page }) => {
  // 延迟真实详情读取，确认列表不提前请求，等待期间仍能看到返回入口。
  await page.setExtraHTTPHeaders({ 'x-jobhunter-test-delay-section': 'job-detail' });
  const details: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (/^\/(?:api\/)?jobs\/[a-f0-9-]{36}$/u.test(path)) details.push(path);
  });
  await page.goto('/jobs');
  await expect(page.getByRole('link', { name: '历史算法实习生', exact: true })).toHaveCount(0);
  await page.getByText('筛选职位', { exact: true }).click();
  const keyword = page.getByLabel('关键词');
  await keyword.fill('大模型');
  await page.getByRole('button', { name: '搜索', exact: true }).click();
  await expectQuery(page, { q: '大模型' });
  await expect(page.getByRole('link', { name: 'AI 产品实习生', exact: true })).toHaveCount(0);
  const link = page.getByRole('link', { name: '大模型应用实习生', exact: true });
  await expect(link).toHaveAttribute('href', 'https://careers.tencent.com/campus/agent-intern');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  const list = page.url();
  const detail = page.getByRole('link', { name: '查看职位详情：大模型应用实习生' });
  await detail.focus();
  expect(details).toHaveLength(0);
  await detail.press('Enter');
  await expect(page.getByRole('status', { name: '正在加载职位详情' })).toBeVisible();
  await expect(page.getByRole('link', { name: '← 返回职位列表' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '职位描述' })).toBeVisible();
  expect(details).toEqual([new URL(page.url()).pathname]);
  await page.getByRole('link', { name: '← 返回职位列表' }).click();
  await expect(page).toHaveURL(list);
  await expect(keyword).toHaveValue('大模型');
});

test('职位详情分开呈现规则与模型评分，外部返回地址无效', async ({ page }) => {
  await page.goto('/jobs/018f0000-0000-7000-8000-000000000402?returnTo=https://example.com/unsafe');
  await expect(page.getByRole('region', { name: '规则评分', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: '模型评分', exact: true })).toContainText(
    '暂无模型评分',
  );
  await expect(page.getByRole('link', { name: '← 返回职位列表' })).toHaveAttribute(
    'href',
    /^\/jobs(?:\?|$)/,
  );
});

test('组合筛选正确提交招聘类别、职位、状态和资料版本', async ({ page }) => {
  await page.goto('/jobs?category=internship');
  const form = page.getByRole('form', { name: '职位筛选' });
  for (const [name, option] of [
    ['招聘类别', '校招'],
    ['职位类别', '后端'],
    ['状态', '仅在招'],
    ['排序', '最近发布'],
    ['个人资料版本', '不使用资料匹配'],
  ] as const) {
    await form.getByRole('combobox', { name, exact: true }).click();
    await page.getByRole('option', { name: option, exact: true }).click();
  }
  await form.getByRole('button', { name: '搜索', exact: true }).click();
  await expectQuery(page, {
    category: 'campus',
    subfamily: '后端',
    status: 'active',
    sort: 'published_desc',
    profile: '',
  });
  await expect(page.getByText(/当前类别：校招/)).toBeVisible();
});

test('官网切换至平台只读已保存职位，分页后排序从首页开始', async ({ page }) => {
  let writes = 0;
  page.on('request', (request) => {
    if (request.url().includes('/api/platforms/') && request.method() === 'POST') writes++;
  });
  await page.goto('/jobs');
  const source = page.getByRole('combobox', { name: '来源类型', exact: true });
  await expect(source).toContainText('官网来源');
  await source.click();
  await page.getByRole('option', { name: '招聘平台', exact: true }).click();
  await expect(page.getByText('共 12 个职位', { exact: false })).toBeVisible();
  await page.getByRole('combobox', { name: '招聘平台', exact: true }).click();
  await page.getByRole('option', { name: 'BOSS 直聘', exact: true }).click();
  await expect(page.getByText('共 11 个职位', { exact: false })).toBeVisible();
  const paging = page.getByRole('navigation', { name: '职位分页' });
  await paging.getByRole('combobox').click();
  await page.getByRole('option', { name: '10 条/页', exact: true }).click();
  await paging.getByRole('link', { name: '2', exact: true }).click();
  await expectQuery(page, { provider: 'boss', page: '2' });
  const table = page.getByRole('table', { name: '可投递职位列表' });
  await expect(table.getByRole('link', { name: /^BOSS 平台工程师/ })).toHaveCount(1);
  await table.getByRole('link', { name: '按更新时间升序排列' }).click();
  await expectQuery(page, { provider: 'boss', direction: 'asc', page: null, pageSize: '10' });
  await expect(table.getByRole('link', { name: /^BOSS 平台工程师/ })).toHaveCount(10);
  await expect(table.locator('tbody tr').first()).toContainText('BOSS 平台工程师 1');
  expect(writes).toBe(0);
});

test('首屏不重复拉取，同条件返回复用结果，显式刷新重新读取', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/jobs/list') requests.push(request.url());
  });
  await page.goto('/jobs');
  const list = page.getByRole('table', { name: '可投递职位列表' });
  await expect(list).toBeVisible();
  const change = async (href: string): Promise<void> =>
    page.evaluate((value) => {
      window.history.pushState(null, '', value);
    }, href);
  await page.getByText('筛选职位', { exact: true }).click();
  await expect(page.getByRole('textbox', { name: '关键词' })).toBeVisible();
  expect(requests).toHaveLength(0);
  await change('/jobs?q=missing-keyword&page=1');
  await expect(page.getByText('没有符合条件的职位')).toBeVisible();
  await page.goBack();
  await expect(list).toBeVisible();
  await change('/jobs?page=1&q=missing-keyword');
  await expect(page.getByText('没有符合条件的职位')).toBeVisible();
  expect(requests).toHaveLength(1);
  await page.getByRole('button', { name: '刷新职位' }).click();
  await expect.poll(() => requests.length).toBe(2);
});

// 单选与多选由同一控件触发，服务端应分别创建单职位任务和唯一的批量任务。
for (const count of [1, 2]) {
  test(`勾选 ${String(count)} 个职位提交规则评分，任务详情可定位原职位`, async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 900 });
    await page.goto('/jobs');
    const choices = page.getByRole('checkbox', { name: /^选择职位：/ });
    for (let i = 0; i < count; i += 1) await choices.nth(i).check();
    await page.getByRole('button', { name: `批量评分（${String(count)}）` }).click();
    const panel = page.getByRole('dialog', { name: '选择评分方式' });
    const accepted = page.waitForResponse(
      count === 1 ? '**/api/jobs/*/match' : '**/api/jobs/match',
    );
    await panel.getByRole('button', { name: /^规则评分/ }).click();
    const response = await accepted;
    expect(response.status()).toBe(202);
    const { data } = (await response.json()) as { data: unknown };
    const tasks = Array.isArray(data) ? data : [data];
    expect(tasks).toHaveLength(1);
    const { task } = z
      .object({ task: z.object({ id: z.uuid(), taskType: z.string() }) })
      .parse(tasks[0]);
    expect(task.taskType).toBe(count === 1 ? 'match.score-job' : 'match.score-batch');
    await page.goto(`/tasks?range=all&q=${task.id}&task=${task.id}`);
    const dialog = page.getByRole('dialog', { name: '任务详情' });
    await expect(dialog.getByText('等待中', { exact: true })).toBeVisible();
    if (count === 1) {
      await dialog.getByRole('link', { name: '查看职位详情' }).click();
      await expect(page.getByRole('heading', { name: '职位描述' })).toBeVisible();
      expect(new URL(response.url()).pathname).toBe(`/api${new URL(page.url()).pathname}/match`);
    } else {
      await dialog.getByRole('link', { name: '职位', exact: true }).click();
      await expect(page.getByText('共 2 个职位', { exact: false })).toBeVisible();
      await expectQuery(page, { taskId: task.id });
    }
    await expectQuery(page, { profile: '018f0000-0000-7000-8000-000000000602' });
  });
}
