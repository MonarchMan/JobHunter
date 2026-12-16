import { expect, test } from '@playwright/test';
import { RevisionRegistry } from '@jobhunter/common/data-revisions';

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

test('离开列表暂停请求，返回后保留草稿并合并失效；新宿主重新校验', async ({ page }) => {
  await page.addInitScript(() => {
    class Stream extends EventTarget {
      onmessage: ((event: MessageEvent<string>) => void) | null = null;
      private readonly notify = (event: Event): void => {
        this.onmessage?.(event as MessageEvent<string>);
      };
      constructor() {
        super();
        window.addEventListener('fixture-snapshot', this.notify);
      }
      close(): void {
        window.removeEventListener('fixture-snapshot', this.notify);
      }
    }
    Object.defineProperty(window, 'EventSource', { value: Stream });
  });
  let requests = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/jobs/list') requests++;
  });
  const registry = new RevisionRegistry();
  const emit = async (source = registry): Promise<void> =>
    page.evaluate((data) => {
      window.dispatchEvent(new MessageEvent('fixture-snapshot', { data }));
    }, JSON.stringify(source.snapshot()));
  await page.goto('/jobs');
  await page.getByText('筛选职位', { exact: true }).click();
  const keyword = page.getByRole('textbox', { name: '关键词' });
  await keyword.fill('保留草稿');
  await emit();
  const nav = page.getByRole('navigation', { name: '主导航' });
  await nav.getByRole('link', { name: '任务', exact: true }).click();
  await expect(page.locator('[data-task-table]')).toBeVisible();
  registry.invalidate(['jobs']);
  await emit();
  registry.invalidate(['jobs']);
  await emit();
  await page.waitForTimeout(1000);
  expect(requests).toBe(0);
  await nav.getByRole('link', { name: '职位', exact: true }).click();
  await expect(keyword).toHaveValue('保留草稿');
  await expect.poll(() => requests).toBe(1);
  await emit(new RevisionRegistry());
  await expect.poll(() => requests).toBe(2);
  await expect(keyword).toHaveValue('保留草稿');
});
