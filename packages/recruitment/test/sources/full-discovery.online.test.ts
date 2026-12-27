import { collectDiscovery } from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it } from 'vitest';
import {
  createBaiduAdapter,
  createBaiduSocialAdapter,
  createJdAdapter,
  createMeituanAdapter,
  createMeituanCampusAdapter,
  createTencentAdapter,
  createTencentCampusAdapter,
  type TencentConfig,
} from '../../src/sources/index.js';
import { firstOnlineJob, onlineContext } from './online-discovery.js';

// 仅纳入原本由总开关控制的匿名采集。按渠道筛选时使用 -t 和独立的来源标识。
describe.skipIf(process.env.JOBHUNTER_ONLINE_SOURCES !== '1')('官网完整采集', () => {
  it('baidu-campus 实习职位先于校招全职职位', async () => {
    const first = await firstOnlineJob(createBaiduAdapter(), 20);
    expect(first.employmentType).toBe('实习');
  }, 130_000);

  it('baidu-social 全职职位', async () => {
    const first = await firstOnlineJob(createBaiduSocialAdapter(), 20, { budgetMs: 180_000 });
    expect(first).toMatchObject({ recruitmentCategory: 'social', employmentType: '全职' });
  }, 190_000);

  it('meituan-campus 校招全职职位与详情', async () => {
    const first = await firstOnlineJob(createMeituanCampusAdapter(), 200);
    expect(first).toMatchObject({ recruitmentCategory: 'campus', employmentType: '全职' });
  }, 130_000);

  it('tencent-campus 校招全职职位与详情', async () => {
    const first = await firstOnlineJob(createTencentCampusAdapter(), 100);
    expect(first).toMatchObject({ recruitmentCategory: 'campus', employmentType: '全职' });
  }, 130_000);

  it('jd-social 社招列表内联正文与重复 ID 诊断', async () => {
    await firstOnlineJob(createJdAdapter(), 100, { budgetMs: 180_000, paced: true });
  }, 240_000);

  it('meituan-social 社招职位与详情', async () => {
    await firstOnlineJob(createMeituanAdapter(), 100, { budgetMs: 180_000, paced: true });
  }, 240_000);

  it('tencent-social 社招职位与独立详情响应', async () => {
    const adapter = createTencentAdapter();
    const config: TencentConfig = { language: 'zh-cn', pageSize: 100 };
    const context = onlineContext(adapter.metadata.key, config, 600_000, 20_000, true);
    const discovery = await collectDiscovery(adapter.discover(context));
    expect(discovery.completion.coverage).toBe('complete');
    expect(discovery.ids.length).toBeGreaterThan(0);
    expect(new Set(discovery.ids).size).toBe(discovery.ids.length);

    const firstId = discovery.ids[0];
    expect(firstId).toBeDefined();
    if (!firstId) return;
    const discovered = {
      externalJobId: firstId,
      sourceUrl: `https://careers.tencent.com/jobdesc.html?postId=${firstId}`,
      raw: await context.http
        .request({
          sourceKey: 'tencent.social',
          requestId: context.requestId,
          url: `https://careers.tencent.com/tencentcareer/api/post/ByPostId?postId=${firstId}&language=zh-cn`,
          allowedHosts: ['careers.tencent.com'],
          signal: context.signal,
          responseType: 'json',
          timeoutMs: context.timeoutMs,
        })
        .then((response) => {
          const body = response.body as { Data?: unknown };
          return body.Data;
        }),
    };
    const detail = await adapter.fetchDetail?.(discovered, context);
    await expect(
      adapter.normalize(
        { discovered, detail: detail ?? null },
        { companyId: context.companyId, sourceId: context.sourceId, config },
      ),
    ).resolves.toHaveProperty('job.externalJobId', firstId);
  }, 660_000);
});
