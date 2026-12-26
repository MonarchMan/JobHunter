import { expect, type Locator, type Page, type Response } from '@playwright/test';

/** 定位页面底部的统一保存入口，与目录中的快捷按钮区分。 */
export function saveSettingsButton(page: Page): Locator {
  return page.getByRole('button', { name: '保存设置', exact: true });
}

/** 等待指定设置分组的实际写入，忽略同一路由的预热读取。 */
export async function saveSettingsPatch(page: Page, path = '/api/settings'): Promise<Response> {
  const [response] = await Promise.all([
    page.waitForResponse((res) => res.url().endsWith(path) && res.request().method() === 'PATCH'),
    saveSettingsButton(page).click(),
  ]);
  expect(response.status()).toBe(200);
  return response;
}
