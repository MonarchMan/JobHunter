import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

/** 构造测试输入或执行断言的辅助逻辑。 */
interface CreateResearchResponse {
  readonly data?: {
    readonly detail: {
      readonly outputPath: string;
      readonly request: {
        readonly id: string;
        readonly requestFingerprint: string;
      };
    };
  };
}

test.describe('外部 Agent 网友面经研究', () => {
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
    for (const width of [1280, 768, 320]) {
      await page.setViewportSize({ width, height: 820 });
      await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width);
    }
    const previous = new URL(page.url()).pathname;
    await task.click();
    await expect(page.getByRole('dialog', { name: '任务详情' })).toBeVisible();
    const query = new URL(page.url()).searchParams;
    expect(query.get('range')).toBe('all');
    expect(query.get('task')).toBeTruthy();
    expect(query.get('task')).toBe(query.get('q'));
    expect(query.get('returnTo')).toBe(previous);
  });

  test('creates a brief, imports and reviews a bundle, then filters accepted records', async ({
    page,
  }) => {
    const unique = String(Date.now());
    const role = `后端浏览器测试-${unique}`;
    const firstCompany = `研究公司甲-${unique}`;
    const secondCompany = `研究公司乙-${unique}`;
    const firstSourceTitle = `后端一面记录-${unique}`;
    const secondSourceTitle = `系统设计记录-${unique}`;

    await page.setViewportSize({ width: 1280, height: 950 });
    await page.goto('/interview/research');

    await expect(page.getByRole('heading', { name: '网友面经', level: 1 })).toBeVisible();
    const brief = page.locator('form').filter({
      has: page.getByRole('button', { name: '创建研究', exact: true }),
    });
    await brief.getByLabel('目标岗位').fill(role);
    await brief.getByLabel('目标公司').fill(`${firstCompany}、${secondCompany}`);
    await expect(brief.getByLabel('面试阶段')).toBeHidden();
    await brief.getByText('更多条件', { exact: true }).click();
    const questionLimit = brief.getByRole('spinbutton', { name: '每个来源最多问题数' });
    await expect(questionLimit).toHaveValue('50');
    await expect(questionLimit).toHaveAttribute('max', '50');
    await brief.getByLabel('面试阶段').fill('技术一面、系统设计');
    await brief.getByLabel('只允许这些域名（可选）').fill('nowcoder.com');

    const creation = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/interview/research',
    );
    await brief.getByRole('button', { name: '创建研究', exact: true }).click();
    const creationResponse = await creation;
    expect(creationResponse.ok()).toBe(true);
    const created = (await creationResponse.json()) as CreateResearchResponse;
    const request = created.data?.detail.request;
    expect(request).toBeDefined();
    if (!request) throw new Error('Research creation response did not include a request.');

    await expect(page).toHaveURL(`/interview/research/${request.id}`, { timeout: 45_000 });
    await expect(page.getByRole('heading', { name: role, level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: '下载 .md' })).toHaveAttribute(
      'href',
      `/api/interview/research/${request.id}/prompt`,
    );
    await expect(page.getByRole('link', { name: '下载 .json' })).toHaveAttribute(
      'href',
      `/api/interview/research/${request.id}/schema`,
    );
    await expect(page.getByRole('combobox', { name: '研究执行方式' })).toHaveText(
      '配置模型（推荐）',
    );

    const origin = new URL(page.url()).origin;
    const [promptResponse, schemaResponse] = await Promise.all([
      page.request.get(`${origin}/api/interview/research/${request.id}/prompt`),
      page.request.get(`${origin}/api/interview/research/${request.id}/schema`),
    ]);
    expect(promptResponse.ok()).toBe(true);
    expect(promptResponse.headers()['content-type']).toContain('text/markdown');
    const prompt = await promptResponse.text();
    expect(prompt).toContain(role);
    expect(prompt).toContain(request.requestFingerprint);
    expect(prompt).toContain('每个来源最多问题：50');
    expect(prompt).toContain('输出 Schema 版本：community-research-bundle@v2');

    expect(schemaResponse.ok()).toBe(true);
    expect(schemaResponse.headers()['content-type']).toContain('application/schema+json');
    const schema = (await schemaResponse.json()) as {
      readonly properties?: {
        readonly schemaVersion?: { readonly const?: string };
      };
    };
    expect(schema.properties?.schemaVersion?.const).toBe('community-research-bundle@v2');

    const bundle = {
      schemaVersion: 'community-research-bundle@v2',
      requestFingerprint: request.requestFingerprint,
      generatedAt: '2026-08-30T08:00:00.000Z',
      sources: [
        {
          url: 'https://nowcoder.com/interviews/browser-backend',
          title: firstSourceTitle,
          publishedAt: '2026-08-20T08:00:00.000Z',
          retrievedAt: '2026-08-30T07:00:00.000Z',
        },
        {
          url: 'https://nowcoder.com/interviews/browser-system-design',
          title: secondSourceTitle,
          publishedAt: '2026-08-21T08:00:00.000Z',
          retrievedAt: '2026-08-30T07:10:00.000Z',
        },
      ],
      experiences: [
        {
          company: firstCompany,
          role,
          stage: '技术一面',
          occurredAt: '2026-08-18',
          sourceUrl: 'https://nowcoder.com/interviews/browser-backend',
          questions: [
            {
              text: '如何保证后台任务重复执行时的数据一致性？',
              answerExcerpt: '原文提到幂等键、唯一约束和短事务。',
              topics: ['幂等性', '数据库'],
            },
          ],
        },
        {
          company: secondCompany,
          role,
          stage: '系统设计',
          occurredAt: '2026-08-19',
          sourceUrl: 'https://nowcoder.com/interviews/browser-system-design',
          questions: [
            {
              text: '如何设计可追溯的异步任务系统？',
              answerExcerpt: null,
              topics: ['系统设计'],
            },
          ],
        },
      ],
      warnings: ['来源内容尚未由 JobHunter 独立核验。'],
    };
    const outputPath = await page.locator('code').filter({ hasText: 'result.json' }).textContent();
    expect(outputPath).toBeTruthy();
    if (!outputPath) throw new Error('Missing research output path');
    await writeFile(outputPath, JSON.stringify(bundle));
    const bundleImport = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === `/api/interview/research/${request.id}/bundles`,
    );
    await page.getByRole('button', { name: '检查结果文件' }).click();
    expect((await bundleImport).ok()).toBe(true);
    await expect(
      page.getByLabel('通知').getByRole('status').filter({ hasText: '已导入 2 份候选面经' }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: '研究包警告' })).toBeVisible();

    const reviewQueue = page.locator('section[aria-labelledby="candidate-review-title"]');
    const firstCandidate = reviewQueue.getByRole('article').filter({ hasText: firstSourceTitle });
    const firstReviewResponse = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/interview/research/${request.id}/review`) &&
        response.request().method() === 'POST',
      { timeout: 45_000 },
    );
    await firstCandidate.getByRole('button', { name: '接受' }).click();
    expect((await firstReviewResponse).ok()).toBe(true);
    await expect(
      page.getByLabel('通知').getByRole('status').filter({ hasText: '候选已进入网友面经' }),
    ).toBeVisible();
    await expect(firstCandidate).toHaveCount(0);

    const secondCandidate = reviewQueue.getByRole('article').filter({ hasText: secondSourceTitle });
    await secondCandidate.getByRole('button', { name: '接受' }).click();
    await expect(
      page.getByLabel('通知').getByRole('status').filter({ hasText: '候选已进入网友面经' }),
    ).toBeVisible();
    await expect(secondCandidate).toHaveCount(0);
    await expect(page.getByText('请求：已完成')).toBeVisible();

    await page.getByRole('link', { name: '返回研究列表' }).click();
    await expect(page.getByRole('heading', { name: '已接受的网友面经' })).toBeVisible();
    await expect(page.getByRole('heading', { name: firstSourceTitle })).toBeVisible();
    await expect(page.getByRole('heading', { name: secondSourceTitle })).toBeVisible();

    const acceptedArchive = page.getByRole('region', { name: '已接受的网友面经' });
    const documentTimeOrigin = await page.evaluate(() => performance.timeOrigin);
    await acceptedArchive.getByRole('combobox', { name: '公司' }).selectOption(firstCompany);
    await acceptedArchive.getByRole('combobox', { name: '岗位' }).selectOption(role);
    await acceptedArchive.getByRole('combobox', { name: '阶段' }).selectOption('技术一面');
    await acceptedArchive.getByRole('button', { name: '搜索', exact: true }).click();
    await expect
      .poll(() => Object.fromEntries(new URL(page.url()).searchParams.entries()))
      .toEqual({ company: firstCompany, role, stage: '技术一面' });
    await expect(page.getByRole('heading', { name: firstSourceTitle })).toBeVisible();
    await expect(page.getByRole('heading', { name: secondSourceTitle })).toHaveCount(0);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentTimeOrigin);
    await expect(
      page.getByRole('link', { name: `${firstSourceTitle}（在新窗口打开来源）` }),
    ).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(acceptedArchive.getByText('证据摘录：')).toHaveCount(0);
    // 归档时标点经过规范化，使用问题正文定位并核实折叠前已渲染。
    const question = acceptedArchive.getByText(/^如何保证后台任务重复执行时的数据一致性[?？]$/u);
    await expect(question).toHaveCount(1);
    await expect(question).toBeHidden();
    const questionToggle = acceptedArchive.locator('summary').filter({ hasText: '1 个面试问题' });
    await questionToggle.focus();
    await page.keyboard.press('Enter');
    await expect(question).toBeVisible();
    await expect(page.getByText('外部内容 · 未核验')).toBeVisible();

    await page.getByRole('link', { name: '清除' }).click();
    await expect(page.getByRole('heading', { name: secondSourceTitle })).toBeVisible();

    // 研究请求列表的记录链接在导航期间也保持无底部线条。
    await page.reload();
    const record = page
      .getByRole('region', { name: '研究请求' })
      .getByRole('link')
      .filter({ hasText: role });
    const href = `/interview/research/${request.id}`;
    const release = Promise.withResolvers<undefined>();
    await page.route(
      (url) => url.pathname === href,
      async (route) => {
        if (route.request().headers().rsc === '1') await release.promise;
        await route.continue();
      },
    );
    try {
      await record.click();
      await expect(record.locator('[data-navigation-pending]')).toBeAttached();
      await expect(record).toHaveCSS('box-shadow', 'none');
      await expect(record).toHaveCSS('text-decoration-line', 'none');
    } finally {
      release.resolve(undefined);
    }
    await expect(page).toHaveURL(new RegExp(`${href}$`));

    // 研究任务从诊断页打开准确的研究请求，返回后原任务详情仍可直接查看。
    await page.goto(`/tasks?range=all&q=${request.id}&task=${request.id}`);
    const taskDialog = page.getByRole('dialog', { name: '任务详情' });
    await taskDialog.getByRole('link', { name: '查看流程' }).click();
    await expect(page.getByRole('heading', { name: role, level: 1 })).toBeVisible();
    await page.getByRole('link', { name: '← 返回上一页' }).click();
    await expect(taskDialog).toBeVisible();
  });
});
