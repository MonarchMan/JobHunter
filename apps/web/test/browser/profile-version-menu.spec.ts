import { expect, test } from '@playwright/test';

test('只有当前版本提供操作，复制已保存资料且无关联简历时不提供删除', async ({ page }) => {
  // 在测试页面内读取剪贴板写入内容，不改动用户系统剪贴板。
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: (text: string) => {
          sessionStorage.setItem('copiedProfile', text);
          return Promise.resolve();
        },
      },
    });
  });
  await page.goto('/my');
  await expect(page.getByText(/开发者详情|高级维护|敏感数据删除|JSON Pointer/)).toHaveCount(0);
  const response = await page.request.get('/api/profile');
  const saved = (await response.json()) as {
    data: { detail: { current: { effective: unknown } } };
  };
  await page.getByLabel('姓名', { exact: true }).fill('尚未保存的姓名');
  const more = page.getByRole('button', { name: '当前版本更多操作' });
  await expect(more).toHaveCount(1);
  await more.press('Enter');
  const copy = page.getByRole('menuitem', { name: '复制资料 JSON' });
  await expect(copy).toBeFocused();
  await expect(page.getByRole('menuitem', { name: '删除简历及关联数据' })).toHaveCount(0);
  await copy.press('Escape');
  await expect(more).toBeFocused();
  await expect(copy).toHaveCount(0);
  await more.click();
  await copy.click();
  await expect(more).toBeFocused();
  const text = await page.evaluate(() => sessionStorage.getItem('copiedProfile'));
  expect(JSON.parse(text ?? 'null')).toEqual(saved.data.detail.current.effective);
  await expect(page.getByLabel('姓名', { exact: true })).toHaveValue('尚未保存的姓名');
});
