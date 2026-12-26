import { writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

/** 只操作本例新建的草稿，删除与接受互不依赖。 */
async function createDraft(page: Page, question: string): Promise<void> {
  await page.goto('/interview/experiences');
  const form = page.getByRole('form', { name: '在线填写' });
  await form.getByLabel('公司', { exact: true }).fill('测试公司');
  await form.getByLabel('岗位', { exact: true }).fill('平台工程师');
  await form.getByLabel('问题', { exact: true }).fill(question);
  await form.getByRole('button', { name: '生成校对草稿' }).click();
  await expect(page.getByRole('form', { name: '校对后再入库' })).toBeVisible();
}

test('在线校对保存后可重开，确认后才进入历史面经', async ({ page }) => {
  await createDraft(page, '如何设计限流？');
  const answer = page.getByLabel('当时的回答（可留空）');
  await answer.fill('使用令牌桶');
  page.once('dialog', (dialog) => void dialog.dismiss());
  await page.getByRole('link', { name: '返回历史面经' }).click();
  await expect(answer).toHaveValue('使用令牌桶');
  await page.getByRole('button', { name: '保存草稿' }).click();
  await expect(page.getByRole('region', { name: '通知', exact: true })).toContainText('草稿已保存');
  await page.reload();
  await expect(answer).toHaveValue('使用令牌桶');
  await page.getByRole('button', { name: '接受为历史面经' }).click();
  await expect(page.getByRole('heading', { name: '已进入历史面经' })).toBeVisible();
  await expect(page.getByText('使用令牌桶')).toBeVisible();
  await page.goto('/interview/experiences');
  await expect(page.getByRole('link', { name: /测试公司 · 平台工程师/ })).toBeVisible();
});

test('删除当前面经须先预览并明确确认，失败后可重新提交', async ({ page }) => {
  await createDraft(page, '事务失败如何回滚？');
  await page.getByRole('button', { name: '查看删除影响' }).click();
  const dialog = page.getByRole('dialog', { name: /删除/ });
  const submit = dialog.getByRole('button', { name: '永久删除' });
  await expect(submit).toBeDisabled();
  await page.route(
    '**/api/interview/experiences/*/deletion',
    (route) => route.fulfill({ status: 503, json: { error: { message: '删除暂不可用' } } }),
    { times: 1 },
  );
  await dialog.getByRole('textbox').fill('DELETE');
  await submit.click();
  await expect(dialog.getByRole('alert')).toHaveText('删除暂不可用');
  await submit.click();
  await expect(page).toHaveURL(/\/interview\/experiences$/);
});

test('刷新后保留已发布的执行方式，窄屏可直接查看对应任务', async ({ page }) => {
  await page.goto('/interview/research');
  const role = `研究执行方式-${String(Date.now())}`;
  await page.getByLabel('目标岗位').first().fill(role);
  await page.getByRole('button', { name: '创建研究' }).click();
  await expect(page.getByRole('heading', { name: role, level: 1 })).toBeVisible();
  const executor = page.getByRole('combobox', { name: '研究执行方式' });
  await executor.click();
  await page.getByRole('option', { name: 'Codex CLI' }).click();
  await page.getByRole('button', { name: '发布研究任务' }).click();
  const task = page.getByRole('link', { name: '查看任务诊断' });
  await expect(task).toBeVisible();
  await page.reload();
  await expect(executor).toHaveText('Codex CLI');
  await expect(executor).toBeDisabled();
  await page.setViewportSize({ width: 390, height: 844 });
  const previous = new URL(page.url()).pathname;
  await task.click();
  await expect(page.getByRole('dialog', { name: '任务详情' })).toBeVisible();
  const query = new URL(page.url()).searchParams;
  expect(query.get('range')).toBe('all');
  expect(query.get('task')).toBeTruthy();
  expect(query.get('task')).toBe(query.get('q'));
  expect(query.get('returnTo')).toBe(previous);
});

test('本地结果文件经审核后按公司筛选，可回查题目和原始来源', async ({ page }) => {
  const role = '后端测试-' + String(Date.now());
  await page.goto('/interview/research');
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: '创建研究' }) });
  await form.getByLabel('目标岗位').fill(role);
  await form.getByLabel('目标公司').fill('研究公司甲、研究公司乙');
  await form.getByText('更多条件').click();
  await expect(form.getByRole('spinbutton', { name: '每个来源最多问题数' })).toHaveValue('50');
  const created = page.waitForResponse(
    (res) => res.request().method() === 'POST' && res.url().endsWith('/api/interview/research'),
  );
  await form.getByRole('button', { name: '创建研究' }).click();
  const { data } = (await (await created).json()) as {
    data: { detail: { request: { requestFingerprint: string }; outputPath: string } };
  };
  const { request, outputPath } = data.detail;
  await expect(page.locator('code').filter({ hasText: 'result.json' })).toHaveText(outputPath);

  // 模拟外部 Agent 写入指定结果文件，校验、审核和查询使用真实隔离服务。
  const sources = ['甲', '乙'].map((key, index) => ({
    url: 'https://nowcoder.com/interviews/backend-' + String(index),
    title: '后端面经' + key,
    publishedAt: '2026-08-20T08:00:00.000Z',
    retrievedAt: '2026-08-30T07:00:00.000Z',
  }));
  const bundle = {
    schemaVersion: 'community-research-bundle@v2',
    requestFingerprint: request.requestFingerprint,
    generatedAt: '2026-08-30T08:00:00.000Z',
    sources,
    experiences: sources.map(({ url }, index) => ({
      company: index ? '研究公司乙' : '研究公司甲',
      role,
      stage: '技术一面',
      occurredAt: '2026-08-18',
      sourceUrl: url,
      questions: [
        {
          text: index ? '如何设计限流系统？' : '如何保证任务幂等？',
          answerExcerpt: null,
          topics: ['分布式系统'],
        },
      ],
    })),
    warnings: [],
  };
  await writeFile(outputPath, JSON.stringify(bundle), { flag: 'wx' });
  await page.getByRole('button', { name: '检查结果文件' }).click();
  const queue = page.getByRole('region', { name: '候选审核' });
  for (const { title } of sources) {
    const candidate = queue.getByRole('article').filter({ hasText: title });
    await candidate.getByRole('button', { name: '接受' }).click();
    await expect(candidate).toHaveCount(0);
  }
  await expect(page.getByText('请求：已完成')).toBeVisible();
  await page.getByRole('link', { name: '返回研究列表' }).click();
  const records = page.getByRole('region', { name: '已接受的网友面经' });
  await expect(records.getByRole('heading', { name: '后端面经乙' })).toBeVisible();
  await records.getByRole('combobox', { name: '公司' }).selectOption('研究公司甲');
  await records.getByRole('button', { name: '搜索', exact: true }).click();
  await expect(records.getByRole('heading', { name: '后端面经乙' })).toHaveCount(0);
  await expect(records.getByRole('link', { name: /后端面经甲/ })).toHaveAttribute(
    'rel',
    'noopener noreferrer',
  );
  await records.locator('summary').filter({ hasText: '1 个面试问题' }).press('Enter');
  await expect(records.getByText(/^如何保证任务幂等[?？]$/u)).toBeVisible();
});
