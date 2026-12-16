import { expect, test } from '@playwright/test';

for (const width of [1280, 390]) {
  test(`maintenance audit is read-only at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tasks?range=all&type=maintenance.sqlite');
    // 窄屏只改变表格视觉布局，维护记录仍保留同一行语义。
    const record = page
      .getByRole('table', { name: '后台任务列表' })
      .getByRole('row')
      .filter({ hasText: '数据库空间整理' });
    await expect(record.getByRole('cell').last()).toBeEmpty();
    await expect(record.getByRole('button', { name: /重试任务|取消任务/ })).toHaveCount(0);
    const trigger = record.getByRole('button', { name: '数据库空间整理' });
    await trigger.hover();
    expect(
      await trigger.evaluate((button) => button.closest('[title]')?.getAttribute('title')),
    ).toBeFalsy();
    await trigger.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: '任务详情' });
    await expect(dialog).toContainText('系统自动维护');
    await expect(dialog.getByRole('button', { name: /重试任务|取消任务/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width);
  });
}
