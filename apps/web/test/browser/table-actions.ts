import { expect, type Page } from '@playwright/test';

/** 点击暂停确认任务页已水合，避免后续交互被自动刷新打断。 */
export async function openTasks(page: Page, query = 'range=all'): Promise<void> {
  await page.goto(query ? `/tasks?${query}` : '/tasks');
  await page.getByRole('button', { name: '暂停自动刷新' }).click();
}

/** 只核对与当前操作有关的参数，null 表示参数应已清除。 */
export async function expectQuery(
  page: Page,
  params: Record<string, string | null>,
): Promise<void> {
  await expect(page).toHaveURL((url) =>
    Object.entries(params).every(([name, value]) => url.searchParams.get(name) === value),
  );
}
