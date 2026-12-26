import type { WebResumeDeletionImpact } from '@jobhunter/user/contracts/web';
import { expect, test, type Page } from '@playwright/test';

const profile = '/my?profile=018f0000-0000-7000-8000-000000000620';
const action = '删除简历及关联数据';

/** 合成两次预览，独立于其他用例是否已应用候选版本。 */
function preview(url: string, changed = false): WebResumeDeletionImpact {
  const resumeDocumentId = new URL(url).pathname.split('/')[3] ?? '';
  expect(resumeDocumentId).toMatch(/^018f0000-0000-7000-8000-00000000062[67]$/);
  return {
    resumeDocumentId,
    impactHash: (changed ? 'b' : 'a').repeat(64),
    counts: {
      resumeDocuments: 1,
      profiles: 1,
      profileVersions: 2,
      matchResults: changed ? 9 : 3,
      agentRuns: 1,
      artifacts: 2,
      resumeDrafts: 0,
      resumeExports: 0,
    },
    warnings: ['删除不可撤销，关联的匹配结果也将删除。'],
  };
}

/** 只通过用户可见的当前版本菜单打开删除预览。 */
async function openPreview(page: Page): Promise<void> {
  await page.getByRole('button', { name: '当前版本更多操作' }).click();
  const menu = page.getByRole('menu', { name: '当前版本操作' });
  await expect(menu).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: test.info().outputPath('profile-menu.png') });
  await page.getByRole('menuitem', { name: action }).click();
}

test('删除按需预览，影响变化时重新确认，成功仅提示任务已创建', async ({ page }) => {
  let previews = 0;
  const hashes: string[] = [];
  const release = Promise.withResolvers<undefined>();
  // 1、拦截全部简历请求，测试中绝不向共享夹具发送删除命令。
  await page.route('**/api/resumes/**', async (route) => {
    const request = route.request();
    expect(request.url()).toMatch(/\/deletion$/);
    if (request.method() === 'GET') {
      previews += 1;
      return route.fulfill({ json: { data: preview(request.url(), previews > 1) } });
    }
    expect(request.method()).toBe('POST');
    expect(request.headers()['x-jobhunter-csrf']).toBeTruthy();
    const body = request.postDataJSON() as { expectedImpactHash: string };
    expect(body).toMatchObject({ confirmation: 'DELETE', idempotencyToken: expect.any(String) });
    hashes.push(body.expectedImpactHash);
    if (hashes.length === 1) {
      return route.fulfill({ status: 409, json: { error: { code: 'DELETION_IMPACT_CHANGED' } } });
    }
    await release.promise;
    return route.fulfill({ status: 202, json: { data: { taskId: 'mock-deletion' } } });
  });
  await page.goto(profile);
  const trigger = page.getByRole('button', { name: '当前版本更多操作' });
  await expect(trigger).toBeVisible();
  expect(previews).toBe(0);
  await openPreview(page);
  const dialog = page.getByRole('dialog', { name: action });
  await expect(dialog.locator('dt')).toHaveCount(8);
  await dialog.screenshot({ path: test.info().outputPath('profile-delete.png') });
  await expect(dialog).toContainText('删除不可撤销');
  const matches = dialog.locator('dl > div').filter({ hasText: '匹配结果' });
  await expect(matches.locator('dd')).toHaveText('3');
  const input = dialog.getByLabel('输入 DELETE 确认');
  const submit = dialog.getByRole('button', { name: '创建删除任务' });
  await input.fill('delete');
  await expect(submit).toBeDisabled();
  await input.fill('DELETE');
  await submit.click();

  // 2、服务器拒绝旧快照后，仅刷新预览，不能自动提交变化后的范围。
  await expect(dialog.getByRole('alert')).toContainText('删除范围已变化');
  await expect(matches.locator('dd')).toHaveText('9');
  await expect(input).toHaveValue('');
  await expect(submit).toBeDisabled();
  expect(previews).toBe(2);
  expect(hashes).toEqual(['a'.repeat(64)]);
  try {
    await input.fill('DELETE');
    await submit.click();
    await expect(dialog.getByRole('button', { name: '提交中…' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
  } finally {
    release.resolve(undefined);
  }
  await expect(page.getByText('简历删除任务已创建。')).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  expect(hashes).toEqual(['a'.repeat(64), 'b'.repeat(64)]);
});

test('窄屏删除预览失败可重试，取消后丢弃确认文字', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 560 });
  let previews = 0;
  await page.route('**/api/resumes/**', async (route) => {
    expect(route.request().method()).toBe('GET');
    previews += 1;
    if (previews === 1) {
      return route.fulfill({ status: 503, json: { error: { message: '预览暂时不可用。' } } });
    }
    return route.fulfill({ json: { data: preview(route.request().url()) } });
  });
  await page.goto(profile);
  await openPreview(page);
  const dialog = page.getByRole('dialog', { name: action });
  await expect(dialog.getByRole('alert')).toHaveText('预览暂时不可用。');
  await dialog.getByRole('button', { name: '重新预览' }).click();
  const input = dialog.getByLabel('输入 DELETE 确认');
  await input.fill('DELETE');
  expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await expect(page.locator('html')).toHaveCSS('overflow', 'hidden');
  await dialog.screenshot({ path: test.info().outputPath('profile-delete.png') });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: '当前版本更多操作' })).toBeFocused();
  await openPreview(page);
  await expect(input).toHaveValue('');
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(dialog).toBeHidden();
  expect(previews).toBe(3);
});
