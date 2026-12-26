import { glob } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { expect, test } from '@playwright/test';
import { writeHeaders } from './request-headers.js';

/** 按业务分组，自动发现新页面。并行插槽和路由组不占 URL 路径。 */
const routes = new Set([
  '/my?tab=applications',
  '/my?tab=profile',
  '/tasks?tab=usage',
  '/tasks?tab=pricing',
  '/sources?channel=platform',
]);
for await (const file of glob('**/page.tsx', { cwd: new URL('../../app/', import.meta.url) })) {
  const parts = file
    .split(path.sep)
    .slice(0, -1)
    .filter((name) => !/^[@(]/.test(name));
  routes.add('/' + parts.join('/'));
}
const groups = Map.groupBy([...routes].sort(), (route) => {
  const area = /^\/([^/?]+)/.exec(route)?.[1];
  if (area === 'applications' || area === 'profile' || area === 'resume-studio') return 'my';
  if (area === 'agent-runs') return 'tasks';
  if (area === 'extensions') return 'sources';
  return area ?? 'dashboard';
});
let destinations: Record<string, string>;
test.beforeAll(async ({ request }) => {
  test.setTimeout(60_000);
  // 1、只在已通过全局身份门禁的隔离夹具中创建动态详情页记录。
  const headers = await writeHeaders(request);
  const draftResponse = await request.post('/api/resume-drafts', {
    headers,
    data: { profileId: '018f0000-0000-7000-8000-000000000631', templateKey: 'clean-single-column' },
  });
  expect(draftResponse.ok(), await draftResponse.text()).toBe(true);
  const draft = z
    .object({ data: z.object({ draft: z.object({ id: z.string() }) }) })
    .parse(await draftResponse.json());
  const experienceResponse = await request.post('/api/interview/experiences/online', {
    headers,
    data: {
      company: '页面验收公司',
      role: '工程师',
      stage: '技术面试',
      occurredOn: null,
      outcome: null,
      difficulty: null,
      tags: [],
      notes: null,
      questions: [{ question: '如何保证事务原子性？', answer: null, reflection: null }],
    },
  });
  expect(experienceResponse.ok(), await experienceResponse.text()).toBe(true);
  const experience = z
    .object({ data: z.object({ documentId: z.string() }) })
    .parse(await experienceResponse.json());
  const researchResponse = await request.post('/api/interview/research', {
    headers,
    data: {
      targetRoles: ['页面验收工程师'],
      companies: [],
      locations: [],
      levels: [],
      stages: [],
      dateFrom: null,
      dateTo: null,
      language: 'zh-CN',
      maxSources: 1,
      maxQuestionsPerSource: 1,
      allowedDomains: [],
      blockedDomains: [],
    },
  });
  expect(researchResponse.ok(), await researchResponse.text()).toBe(true);
  const research = z
    .object({ data: z.object({ detail: z.object({ request: z.object({ id: z.string() }) }) }) })
    .parse(await researchResponse.json());

  destinations = {
    '/jobs/[id]': '/jobs/018f0000-0000-7000-8000-000000000401',
    '/agent-runs/[id]': '/agent-runs/018f0000-0000-7000-8000-000000000801',
    '/interview/experiences/[id]': `/interview/experiences/${experience.data.documentId}`,
    '/interview/research/[id]': `/interview/research/${research.data.detail.request.id}`,
    '/resume-studio/[draftId]': `/resume-studio/${draft.data.draft.id}`,
  };
});

for (const [area, pages] of groups) {
  test(`${area} 各页面可加载且窄屏不溢出`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => {
      errors.push(error.message);
    });
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('response', (response) => {
      if (response.status() >= 500) errors.push(`${String(response.status())} ${response.url()}`);
    });
    for (const route of pages) {
      await test.step(route, async () => {
        const url = destinations[route] ?? route;
        expect(url, '动态页必须使用可访问的夹具记录').not.toContain('[');
        // AI 对话直接加载会话。其余页面由客户端订阅变更，等首帧即可验证客户端启动。
        const stream =
          route === '/interview' ? null : page.waitForResponse('**/api/data-revisions');
        const response = await page.goto(url);
        expect(response?.status()).toBe(200);
        if (stream) expect((await stream).ok()).toBe(true);
        else await expect(page.getByRole('textbox', { name: '消息', exact: true })).toBeEditable();
        // 流式页面短暂同时存在占位标题与正文标题，替换完成后只应有一个。
        await expect(page.locator('h1')).toHaveCount(1);
        await expect(page.locator('h1')).toBeVisible();
        await expect(page.getByRole('heading', { name: '404', exact: true })).toHaveCount(0);
        await expect(page.locator('body')).not.toContainText('Application error:');
        for (const [width, height] of [
          [320, 568],
          [568, 320],
        ] as const) {
          await page.setViewportSize({ width, height });
          await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width);
        }
        expect(errors).toEqual([]);
      });
    }
  });
}
