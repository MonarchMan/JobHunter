import { expect, test } from '@playwright/test';

/** 新增官网公司的图片使用本地资产，在桌面与窄屏均能解码。 */
test('renders official company logos from local files (UIR-016, SEM-006)', async ({ page }) => {
  const companies = [
    ['vivo', 'vivo'],
    ['京东', 'jd'],
    ['阿里巴巴', 'alibaba'],
    ['网易', 'netease'],
    ['字节跳动', 'bytedance'],
    ['腾讯', 'tencent'],
    ['快手', 'kuaishou'],
    ['哔哩哔哩', 'bilibili'],
    ['滴滴', 'didi'],
    ['携程', 'ctrip'],
    ['米哈游', 'mihoyo'],
    ['中芯国际', 'smic'],
    ['长江存储', 'ymtc'],
    ['荣耀', 'honor'],
    ['联想', 'lenovo'],
    ['传音', 'transsion'],
    ['影石', 'insta360'],
    ['石头科技', 'roborock'],
    ['小马智行', 'ponyai'],
    ['文远知行', 'weride'],
    ['卓驭科技', 'zyt'],
    ['德赛西威', 'desaysv'],
    ['禾赛科技', 'hesai'],
    ['零跑汽车', 'leapmotor'],
    ['追觅科技', 'dreame'],
    ['拓竹科技', 'bambulab'],
    ['安克创新', 'anker'],
    ['科沃斯', 'ecovacs'],
    ['库犸科技', 'mammotion'],
    ['柏楚电子', 'fscut'],
    ['吉利汽车', 'geely'],
    ['极氪', 'zeekr'],
    ['黑芝麻智能', 'blacksesame'],
    ['速腾聚创', 'robosense'],
    ['零一汽车', 'zeron'],
    ['经纬恒润', 'hirain'],
    ['节卡机器人', 'jaka'],
    ['奥普特', 'opt'],
    ['中控技术', 'supcon'],
    ['梅卡曼德', 'mechmind'],
    ['埃夫特', 'efort'],
    ['三一集团', 'sany'],
  ] as const;
  // 1、访问实际来源页面；不请求任何外部品牌资源。
  const externalImages: string[] = [];
  page.on('request', (request) => {
    if (
      request.resourceType() === 'image' &&
      !/^(127\.0\.0\.1|localhost)$/.test(new URL(request.url()).hostname)
    )
      externalImages.push(request.url());
  });
  for (const [width, columns] of [
    [1280, 3],
    [390, 1],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/sources?pageSize=${String(columns * 30)}&pageRows=30`);
    await expect(page.getByRole('navigation', { name: '招聘来源分页' })).toBeVisible();
    const hrefs = await page
      .getByRole('navigation', { name: '招聘来源分页' })
      .getByRole('link')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? '/sources'));
    const found = new Set<string>();
    // 2、按实际分页查找，不假设新增公司永远位于同一页。
    for (const href of hrefs) {
      await page.goto(href);
      await expect(page.locator('[data-company-source-card]').first()).toBeVisible();
      for (const [name, slug] of companies) {
        const card = page
          .locator('[data-company-source-card]')
          .filter({ has: page.getByRole('heading', { name, exact: true }) });
        if ((await card.count()) === 0) continue;
        found.add(name);
        const image = card.locator(`img[src^="/plugin-media/company.${slug}?hash="]`);
        await expect(image).toBeVisible();
        await expect(image).toHaveAttribute('alt', '');
        await expect
          .poll(() =>
            image.evaluate(
              (element: HTMLImageElement) => element.complete && element.naturalWidth > 0,
            ),
          )
          .toBe(true);
        const box = await image.boundingBox();
        expect(box?.width).toBeGreaterThan(20);
        expect(box?.width).toBeLessThanOrEqual(32);
      }
    }
    expect([...found].sort()).toEqual(companies.map(([name]) => name).sort());
  }
  expect(externalImages).toEqual([]);
});
