import { expect, test } from '@playwright/test';

test('re-extraction stays pending until selected fields are explicitly confirmed', async ({
  page,
}) => {
  await page.goto('/my?profile=018f0000-0000-7000-8000-000000000620');
  const review = page.getByRole('region', { name: '提取结果确认' });
  await expect(review).toHaveCount(0);
  const entry = page
    .getByRole('region', { name: '导入简历' })
    .getByRole('button', { name: '解析覆盖', exact: true });
  await expect(entry).toBeEnabled();
  // 1、已有候选时直接从导入卡进入逐字段审核，不需要重新上传文件。
  await entry.click();
  await expect(review).toBeVisible({ timeout: 30_000 });
  const overview = page.getByRole('region', { name: '简历版本' });
  await expect(overview.getByRole('heading', { name: '当前版本 V1', exact: true })).toBeVisible();
  await expect(overview.getByText('第一份简历.pdf', { exact: true })).toBeVisible();
  await expect(overview).not.toContainText('研发岗位简历.pdf');
  await expect(overview.getByRole('heading', { name: '历史版本' })).toHaveCount(0);
  await expect(review.getByRole('button', { name: '应用所选字段' })).toBeDisabled();
  await review.locator('summary').filter({ hasText: '专业技能' }).click();
  await review.getByRole('checkbox', { name: '应用专业技能' }).check();
  await entry.click();
  await expect(review).toBeHidden();
  await entry.click();
  await expect(review.getByRole('checkbox', { name: '应用专业技能' })).toBeChecked();
  await review.getByRole('button', { name: '应用所选字段' }).click();
  await expect(overview.getByRole('heading', { name: '当前版本 V3', exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await expect(review).toHaveCount(0);
  await expect(entry).toBeVisible();
  await expect(entry).toBeDisabled();
  const history = overview.getByRole('article', { name: '历史版本' });
  const source =
    '/Users/fixture/Documents/求职/简历归档/very-long-folder-for-resume-import-without-spaces/研发岗位简历.pdf';
  await expect(overview.getByText(source, { exact: true })).toBeVisible();
  await expect(overview.getByText('专业技能', { exact: true })).toBeVisible();
  await expect(overview).not.toContainText('自我评价');
  await expect(history.getByRole('listitem')).toHaveCount(1);
  await expect(history).toContainText('V1');
  await expect(history.getByText('第一份简历.pdf', { exact: true })).toBeVisible();
  await expect(overview).not.toContainText('V2');
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overview.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await overview.screenshot({ path: test.info().outputPath(`versions-${String(width)}.png`) });
  }
  const current = await page.request.get(
    '/api/profile?profile=018f0000-0000-7000-8000-000000000620',
  );
  const body = (await current.json()) as {
    data: {
      detail: {
        current: { effective: { professionalSkills: string; selfEvaluation: string | null } };
      };
    };
  };
  expect(body.data.detail.current.effective.professionalSkills).toBe(
    '候选提取：熟练使用 TypeScript',
  );
  expect(body.data.detail.current.effective.selfEvaluation).not.toBe('此字段未选择时不应应用');
  expect(JSON.stringify(body)).not.toContain('/Users/fixture/');
});
