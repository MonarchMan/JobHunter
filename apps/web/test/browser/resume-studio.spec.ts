import { expect, test, type Page } from '@playwright/test';
import { writeHeaders } from './request-headers.js';

// 简历制作独占画像，避免核心流程的偏好修改污染初始草稿。
const profileId = '018f0000-0000-7000-8000-000000000621';

/** 两个资料入口都通过模板选择打开相同档案的制作页。 */
async function openStudio(page: Page, path: '/my' | '/profile' = '/profile'): Promise<void> {
  await page.goto(`${path}?profile=${profileId}`);
  await page.getByRole('combobox', { name: '简历模板' }).click();
  await page.getByRole('option', { name: '简洁单页' }).click();
  await page.getByRole('button', { name: '导出', exact: true }).click();
  await page.waitForURL(/\/resume-studio\//u);
  await expect(page.locator('[data-resume-studio]')).toBeVisible();
}

for (const path of ['/my', '/profile'] as const) {
  test(`从 ${path} 导出后直接返回原档案，不写入未编辑的草稿`, async ({ page }) => {
    const saves: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'PATCH') saves.push(request.url());
    });
    await openStudio(page, path);
    await page.getByRole('button', { name: '返回个人资料' }).click();
    await expect(page).toHaveURL(`${path}?profile=${profileId}#resume-basic`);
    await expect(page.getByLabel('姓名', { exact: true })).toBeVisible();
    expect(saves).toEqual([]);
  });
}

test('自动保存排队时改回原值，返回后重新打开仍保留最后的输入', async ({ page }) => {
  await openStudio(page, '/my');
  const name = page.locator('iframe').contentFrame().locator('[data-field="basicInfo.name"]');
  const status = page.locator('[data-resume-save-state]');
  await name.fill('原始候选人');
  await name.press('Tab');
  await expect(status).toHaveText('已保存');
  // 模拟前一次保存仍在网络中，下一次失焦时恰好改回服务端旧值。
  const pending = Promise.withResolvers<undefined>();
  const names: string[] = [];
  await page.route('**/api/resume-drafts/*', async (route) => {
    if (route.request().method() === 'PATCH') {
      const data = route.request().postDataJSON() as {
        content: { basicInfo: { name: string } };
      };
      names.push(data.content.basicInfo.name);
      if (names.length === 1) await pending.promise;
    }
    await route.continue();
  });
  try {
    await name.fill('临时候选人');
    await name.press('Tab');
    await expect.poll(() => names).toEqual(['临时候选人']);
    await name.fill('原始候选人');
    await page.getByRole('button', { name: '返回个人资料' }).click();
    await expect(page).toHaveURL(/\/resume-studio\//u);
  } finally {
    pending.resolve(undefined);
  }
  await expect(page).toHaveURL(`/my?profile=${profileId}#resume-basic`);
  await openStudio(page, '/my');
  await page.reload();
  await expect(name).toHaveText('原始候选人');
  expect(names).toEqual(['临时候选人', '原始候选人']);
});

test('模板草稿编辑后可预览只读结果并回到编辑状态', async ({ page }) => {
  await openStudio(page);
  const canvas = page.locator('iframe').contentFrame();
  const name = canvas.locator('[data-field="basicInfo.name"]');
  await name.fill('预览候选人');
  await page.getByRole('button', { name: '增大字号' }).click();
  await expect(page.locator('[data-resume-save-state]')).toContainText('已保存');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '预览', exact: true }).click();
  const preview = page.getByRole('dialog', { name: /导出效果预览/ });
  const paper = preview.locator('iframe').contentFrame();
  await expect(paper.getByText('预览候选人', { exact: true })).toBeVisible();
  await expect(paper.locator('[contenteditable]')).toHaveCount(0);
  await preview.getByRole('button', { name: '返回编辑' }).click();
  await expect(name).toBeEditable();
});

test('导出失败后重试沿用原格式，恢复后下载 HTML', async ({ page }) => {
  await openStudio(page);
  await page.route(
    '**/api/resume-drafts/*/exports',
    (route) => route.fulfill({ status: 503, json: { error: { message: '导出暂不可用' } } }),
    { times: 1 },
  );
  await page.getByRole('button', { name: '导出 HTML' }).click();
  const status = page.locator('[data-resume-save-state]');
  await expect(status).toContainText('导出暂不可用');
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    status.getByRole('button', { name: '重试' }).click(),
  ]);
  expect(file.suggestedFilename()).toMatch(/\.html$/u);
  await expect(status).toHaveText('HTML 已导出');
});

test('重新生成等待画布失焦保存，失败时窗口内提示并保留编辑入口', async ({ page }) => {
  await openStudio(page);
  await page.setViewportSize({ width: 375, height: 600 });
  // 草稿创建后生成新的画像版本，验证重新生成时只采用已保存的修订号。
  const current = await page.request.get(`/api/profile?profile=${profileId}`);
  const { data } = (await current.json()) as { data: { detail: { current: { id: string } } } };
  const newer = await page.request.patch('/api/profile', {
    headers: await writeHeaders(page.request),
    data: {
      kind: 'set',
      profileId,
      expectedVersionId: data.detail.current.id,
      pointer: '/targetRoles',
      value: ['研发', '大模型应用实习生', 'Agent 实习生'],
    },
  });
  await expect(newer).toBeOK();
  await page.reload();
  // 1、延迟画布失焦保存，确保重新生成请求使用的是保存后的版本。
  const pending = Promise.withResolvers<undefined>();
  const revision = 100;
  await page.route('**/api/resume-drafts/*', async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    await pending.promise;
    await route.fulfill({ json: { data: { draft: { revision } } } });
  });
  await page.route('**/api/resume-drafts/*/refresh', async (route) => {
    expect(route.request().postDataJSON()).toEqual({ expectedRevision: revision });
    await route.fulfill({ status: 503, json: { error: { message: '更新暂不可用' } } });
  });
  const opener = page.getByRole('button', { name: '使用最新在线简历' });
  const dialog = page.getByRole('alertdialog');
  const name = page.locator('iframe').contentFrame().locator('[data-field="basicInfo.name"]');
  try {
    await name.fill('待保存候选人');
    await opener.click();
    await dialog.getByRole('button', { name: '重新生成' }).click();
  } finally {
    pending.resolve(undefined);
  }
  // 2、错误必须留在可见窗口内，退出后仍可继续编辑当前草稿。
  await expect(dialog.getByRole('alert')).toHaveText('更新暂不可用');
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  await expect(name).toHaveText('待保存候选人');
});
