import type { WebProfileDetail, WebResumeDeletionImpact } from '@jobhunter/user/contracts/web';
import { expect, test, type Page } from '@playwright/test';

const editor = '?profile=018f0000-0000-7000-8000-000000000601';
const pendingProfile = '?profile=018f0000-0000-7000-8000-000000000620';

/** 每次保存只新增一个版本，不依赖夹具被其他测试修改过多少次。 */
async function saveResume(page: Page): Promise<void> {
  const currentVersionHeading = page.getByRole('heading', { name: /^当前版本 V\d+$/ });
  const currentVersion = Number(
    (await currentVersionHeading.textContent())?.replace('当前版本 V', ''),
  );
  await page.getByRole('button', { name: '保存简历' }).click();
  await expect(
    page.getByRole('heading', { name: `当前版本 V${String(currentVersion + 1)}` }),
  ).toBeVisible({ timeout: 20_000 });
}

// 浏览器拦截本机选择器，防止测试弹出真实文件窗口。
for (const source of ['本机选择', '拖入'] as const) {
  test(`${source}简历仅提交最后一次选择的文件，成功后清空选择`, async ({ page }) => {
    const file = { id: '018f0000-0000-7000-8000-000000000710', name: '本机简历.pdf', size: 1234 };
    await page.route('**/api/profile/resume?prepare=1', (route) => route.fulfill({ status: 204 }));
    await page.route('**/api/profile/resume?pick=1', (route) =>
      route.fulfill({ json: { data: file } }),
    );
    await page.route('**/api/profile/resume', (route) =>
      route.fulfill({ json: { data: { document: { parseStatus: 'parsed' }, task: null } } }),
    );
    await page.goto('/my' + editor);
    const card = page.getByRole('region', { name: '导入简历' });
    const zone = card.locator('[data-resume-dropzone]');
    const submit = card.getByRole('button', { name: '解析覆盖' });
    await expect(submit).toBeDisabled();
    await zone.press('Enter');
    await expect(zone).toContainText(file.name);
    if (source === '拖入') {
      const buffer = Buffer.from('resume-fixture');
      await zone.drop({ files: { name: '拖入.pdf', mimeType: 'application/pdf', buffer } });
      await expect(zone).toContainText('拖入.pdf');
    }
    const pending = page.waitForRequest('**/api/profile/resume');
    await submit.click();
    const body = (await pending).postDataBuffer()?.toString();
    expect(body).toContain(source === '拖入' ? 'resume-fixture' : file.id);
    expect(body).not.toContain(source === '拖入' ? 'name="selectionId"' : 'name="file"');
    await expect(submit).toBeDisabled();
    await expect(zone).toHaveAccessibleName('点击选择或拖入简历');
  });
}

test('编辑简历、预览和保存时保留正文与匹配技能的证据', async ({ page }) => {
  await page.goto('/my' + editor);
  const outline = page.getByRole('navigation', { name: '在线简历章节' });
  await expect(outline).toBeVisible();
  const sections = await page
    .locator('[data-resume-edit-document] > section')
    .evaluateAll((items) => items.map((item) => '#' + item.id));
  expect(
    await outline
      .getByRole('link')
      .evaluateAll((items) => items.map((item) => item.getAttribute('href'))),
  ).toEqual(sections);
  const name = page.getByLabel('姓名', { exact: true });
  await name.fill('测试候选人');
  await outline.getByRole('link', { name: '专业技能' }).click();
  await page.locator('#resume-skills summary').click();
  await page.getByRole('textbox', { name: '匹配技能', exact: true }).fill('SQL，TypeScript、SQL');
  await page.getByRole('button', { name: '预览', exact: true }).click();
  const preview = page.getByRole('dialog', { name: '简历预览' });
  await expect(preview.getByRole('heading', { name: '测试候选人' })).toBeVisible();
  await expect(preview.getByText(/熟练使用 TypeScript/)).toBeVisible();
  await page.keyboard.press('Escape');
  await saveResume(page);
  await page.reload();
  await expect(name).toHaveValue('测试候选人');
  const result = await page.request.get('/api/profile' + editor);
  const { data } = (await result.json()) as { data: { detail: WebProfileDetail } };
  expect(data.detail.current.effective.skills).toMatchObject([
    { name: 'SQL', evidence: [] },
    {
      name: 'TypeScript',
      level: 'proficient',
      evidence: [{ source: 'resume', quote: 'TypeScript Agent 项目' }],
    },
  ]);
});

test('保存失败保留求职意向，修正后回读学籍、招聘筛选与职位类别', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/my' + editor);
  const category = page.getByRole('combobox', { name: '职位类别', exact: true });
  await category.click();
  // 当前画像已选研发，窄屏直接进入该类别的细分方向。
  const directions = page.getByRole('listbox', { name: '职位类别：研发' });
  await directions.getByRole('option', { name: '算法', exact: true }).press('Enter');
  const role = page.getByRole('textbox', { name: '意向岗位', exact: true });
  await role.fill('大模型算法工程师');
  const student = page.getByRole('combobox', { name: '学籍 / 应届身份' });
  const year = page.getByLabel('毕业届别（年份）', { exact: true });
  await student.click();
  await page.getByRole('option', { name: '在读（非应届）' }).click();
  await year.fill('2027');
  const filters = page.getByRole('group', { name: '招聘平台筛选' });
  const terms = filters.getByLabel('职位标题排除词');
  await terms.fill('外包,销售,外包');
  const max = filters.getByRole('spinbutton', { name: '最高月薪（元）' });
  await filters.getByRole('spinbutton', { name: '最低月薪（元）' }).fill('9000');
  await max.fill('8000');
  const save = page.getByRole('button', { name: '保存简历' });
  await save.click();
  await expect(max).toBeFocused();
  await expect(filters.getByText('月薪上限不能低于下限。')).toBeVisible();
  await max.fill('');
  await page.route(
    '**/api/profile',
    (route) => route.fulfill({ status: 503, json: { error: { message: '暂时无法保存' } } }),
    { times: 1 },
  );
  await save.click();
  await expect(page.getByText('暂时无法保存', { exact: true })).toBeVisible();
  await expect(role).toHaveValue('大模型算法工程师');
  await saveResume(page);
  await page.reload();
  await expect(category).toHaveText('研发 / 算法');
  await expect(role).toHaveValue('大模型算法工程师');
  await expect(student).toContainText('在读（非应届）');
  await expect(year).toHaveValue('2027');
  await expect(terms).toHaveValue('外包，销售');
  await expect(max).toHaveValue('');
});

test('AI 润色仅在确认后写入草稿，放弃编辑时仍使用原文', async ({ page }) => {
  await page.clock.install();
  await page.goto('/my' + editor);
  await page.getByRole('button', { name: '添加项目' }).click();
  await page.getByLabel('项目名称', { exact: true }).last().fill('任务调度');
  const text = page.getByRole('textbox', { name: '项目描述' }).last();
  await text.fill('开发失败任务重试功能');
  await saveResume(page);
  const panel = page.locator('[data-resume-polish]');
  const suggestion = '为任务引入失败重试';
  await page.route('**/api/profile/polish*', (route) => {
    const data =
      route.request().method() === 'POST'
        ? { task: { statusUrl: '/api/profile/polish?task=fixture' } }
        : {
            status: 'succeeded',
            suggestion: {
              sections: ['projects'],
              result: { workExperience: null, projects: [[suggestion]] },
            },
          };
    return route.fulfill({ json: { data } });
  });
  await panel.getByLabel('项目经历').check();
  const submitted = page.waitForResponse('**/api/profile/polish');
  await panel.getByRole('button', { name: 'AI 润色' }).click();
  await (await submitted).finished();
  // 模拟任务已完成，推进到下一次轮询，仍经过页面的真实状态查询。
  await page.clock.fastForward(2_000);
  await expect(panel.getByText(suggestion)).toBeVisible();
  await expect(text).toHaveValue('开发失败任务重试功能');
  await panel.getByRole('button', { name: '应用到草稿' }).click();
  await expect(text).toHaveValue(suggestion);
  page.once('dialog', (dialog) => void dialog.accept());
  await page.reload();
  await expect(text).toHaveValue('开发失败任务重试功能');
});

test('提取结果只应用显式勾选的字段，候选版本不进入历史', async ({ page }) => {
  await page.goto('/my' + pendingProfile);
  const review = page.getByRole('region', { name: '提取结果确认' });
  await expect(review).toHaveCount(0);
  const entry = page
    .getByRole('region', { name: '导入简历' })
    .getByRole('button', { name: '解析覆盖', exact: true });
  await entry.click();
  await expect(review).toBeVisible({ timeout: 30_000 });
  const overview = page.getByRole('region', { name: '简历版本' });
  await expect(overview.getByRole('heading', { name: '当前版本 V1', exact: true })).toBeVisible();
  await expect(review.getByRole('button', { name: '应用所选字段' })).toBeDisabled();
  await review.locator('summary').filter({ hasText: '专业技能' }).click();
  await review.getByRole('checkbox', { name: '应用专业技能' }).check();
  await review.getByRole('button', { name: '应用所选字段' }).click();
  await expect(overview.getByRole('heading', { name: '当前版本 V3', exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await expect(review).toHaveCount(0);
  const history = overview.getByRole('article', { name: '历史版本' });
  await expect(history).toContainText('V1');
  await expect(history.getByText('第一份简历.pdf', { exact: true })).toBeVisible();
  await expect(overview).not.toContainText('V2');
  await page.reload();
  await expect(page.getByRole('textbox', { name: '专业技能', exact: true })).toHaveValue(
    '候选提取：熟练使用 TypeScript',
  );
  await expect(page.getByRole('textbox', { name: '自我评价', exact: true })).not.toHaveValue(
    '此字段未选择时不应应用',
  );
  const result = await page.request.get('/api/profile' + pendingProfile);
  await expect(result).toBeOK();
  expect(await result.text()).not.toContain('/Users/fixture/');
});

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

test('删除按需预览，影响变化时重新确认，成功仅提示任务已创建', async ({ page }) => {
  let previews = 0;
  const hashes: string[] = [];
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
    return route.fulfill({ status: 202, json: { data: { taskId: 'mock-deletion' } } });
  });
  await page.goto('/my' + pendingProfile);
  const action = '删除简历及关联数据';
  await page.getByRole('button', { name: '当前版本更多操作' }).click();
  await page.getByRole('menuitem', { name: action }).click();
  const dialog = page.getByRole('dialog', { name: action });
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
  await input.fill('DELETE');
  await submit.click();
  await expect(page.getByText('简历删除任务已创建。')).toBeVisible();
  await expect(dialog).toBeHidden();
  expect(hashes).toEqual(['a'.repeat(64), 'b'.repeat(64)]);
});
