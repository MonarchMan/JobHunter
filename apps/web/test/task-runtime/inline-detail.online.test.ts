import { parseId } from '@jobhunter/common/domain';
import {
  FetchSourceHttpClient,
  type DiscoverContext,
  type DiscoveryEvent,
  type SourcePageCollection,
  type JobSourceAdapter,
  type DiscoveredJob,
} from '@jobhunter/recruitment/source-contracts';
import {
  bilibiliCampusProtocol,
  createBilibiliCampusAdapter,
  createBilibiliInternAdapter,
  createBilibiliSocialAdapter,
  parseBilibiliSocialJob,
  createKuaishouAdapter,
  firstPartyPhysicalSourceCatalog,
  kuaishouDefinitions,
  kuaishouSite,
  parseKuaishouJob,
  type KuaishouKey,
} from '@jobhunter/recruitment';
import { chromium } from '@playwright/test';
import { expect, it } from 'vitest';
import { z } from 'zod';
import {
  createPlaywrightSourcePageClient,
  resolveBrowserExecutablePath,
} from '@jobhunter/recruitment/tasks/browser-source';

const enabled = process.env.JOBHUNTER_ONLINE_SOURCES === '1';
const selected = new Set((process.env.JOBHUNTER_ONLINE_SOURCE ?? '').split(','));

/** 为每个内联职位来源创建单独会话，核对分页边界、职位性质、正文和详情链接。 */
async function sample<Config extends { pageSize: number }, Detail>(
  adapter: JobSourceAdapter<Config, Detail>,
  channel: 'intern' | 'campus' | 'social',
  detailPrefix: string,
  maximumPages: 2 | 3 = 2,
): Promise<{ first: DiscoveredJob; context: DiscoverContext<Config> }> {
  // 1、各渠道独立使用实际目录身份与生产默认页长。
  const { key } = adapter.metadata;
  const entry = firstPartyPhysicalSourceCatalog.find(({ source }) => source.adapterKey === key);
  if (!entry) throw new Error('Missing source ' + key);
  const bilibili = key.startsWith('bilibili.');
  const config = adapter.configSchema.parse({});
  const page = createPlaywrightSourcePageClient({ maximumPages, pageSampling: 'first-last' });
  const collect = page.collect;
  if (!collect) throw new Error('Browser collection is required.');
  let captured: SourcePageCollection | undefined;
  const context: DiscoverContext<Config> = {
    companyId: parseId(entry.company.id, 'Company'),
    sourceId: parseId(entry.source.id, 'JobSource'),
    requestId: key + '-sample-' + String(Date.now()),
    config,
    cursor: null,
    signal: AbortSignal.timeout(90_000),
    timeoutMs: 30_000,
    http: new FetchSourceHttpClient(),
    page: {
      snapshot: page.snapshot.bind(page),
      collect: async (request) => {
        expect(request.pageSize).toBe(50);
        if (bilibili) expect(request.minimumRequestIntervalMs).toBe(5000);
        captured = await collect(request);
        return captured;
      },
    },
  };
  const jobs: Extract<DiscoveryEvent, { type: 'job' }>[] = [];
  let completion: Extract<DiscoveryEvent, { type: 'complete' }> | undefined;
  for await (const event of adapter.discover(context)) {
    if (event.type === 'job') jobs.push(event);
    if (event.type === 'complete') completion = event;
  }
  if (!captured || !completion || !jobs[0]) throw new Error('Expected real jobs and completion.');
  const total = completion.diagnostics?.expectedCount;
  if (typeof total !== 'number' || total <= 0) throw new Error('Expected positive official total.');
  const lastPage = Math.ceil(total / config.pageSize);
  const expected = maximumPages === 3 ? [1, Math.ceil(lastPage / 2), lastPage] : [1, lastPage];
  expect(captured.pages.map((item) => item.page)).toEqual([...new Set(expected)]);
  expect(completion.diagnostics).toMatchObject({ duplicateIds: 0, totalChanged: false });
  if (lastPage > maximumPages)
    expect(completion).toMatchObject({
      coverage: 'partial',
      diagnostics: { reason: 'sampled_pages' },
    });
  for (const item of captured.pages) {
    if (bilibili) expect(item.total).toBe(total);
    expect(item.records).toHaveLength(
      Math.min(config.pageSize, total - (item.page - 1) * config.pageSize),
    );
  }
  // 2、每条样本都通过生产归一化，验证类别、纯文本、地点与官方深链。
  expect(new Set(jobs.map((item) => item.job.externalJobId)).size).toBe(jobs.length);
  for (const { job } of jobs) {
    const normalized = await adapter.normalize({ discovered: job, detail: null }, context);
    expect(normalized.job.recruitmentCategory).toBe(channel === 'intern' ? 'internship' : channel);
    expect(normalized.job.description).toContain('工作职责');
    expect(normalized.job.description).toContain('工作要求');
    if (bilibili) expect(normalized.job.description).not.toMatch(/<\/?(?:strong|p|br)\b/i);
    expect(normalized.job.locations.length).toBeGreaterThan(0);
    expect(normalized.job.detailUrl).toBe(detailPrefix + job.externalJobId);
  }
  return { first: jobs[0].job, context };
}

/** 单独打开一条官方详情，读取页面发出的请求核对列表内容。 */
async function officialDetail(first: DiscoveredJob, path: string): Promise<unknown> {
  const executablePath = resolveBrowserExecutablePath();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });
  try {
    const detailPage = await browser.newPage();
    const [response] = await Promise.all([
      detailPage.waitForResponse((r) => new URL(r.url()).pathname === path, {
        timeout: 30_000,
      }),
      detailPage.goto(first.sourceUrl, { waitUntil: 'domcontentloaded' }),
    ]);
    expect(response.status()).toBe(200);
    return await response.json();
  } finally {
    await browser.close();
  }
}
// 校招、实习共用校园端点，按各自职位性质校验。社招使用单独的列表和详情协议。
for (const [channel, factory] of [
  ['social', createBilibiliSocialAdapter],
  ['campus', createBilibiliCampusAdapter],
  ['intern', createBilibiliInternAdapter],
] as const) {
  const slug = `bilibili-${channel}`;
  it.skipIf(!enabled || !selected.has(slug))(
    `${slug} 采样分页边界并校验一条官方详情`,
    async () => {
      // 1、按生产默认容量重放首页，实习另采样中间页。
      const adapter = factory();
      const maximumPages = channel === 'intern' ? 3 : 2;
      const site = channel === 'social' ? 'social' : 'campus';
      const detailApi = channel === 'social' ? 'srs' : 'campus';
      const parseJob =
        channel === 'social' ? parseBilibiliSocialJob : bilibiliCampusProtocol(channel).parseJob;
      const { first, context } = await sample(
        adapter,
        channel,
        `https://jobs.bilibili.com/${site}/positions/`,
        maximumPages,
      );
      const response = await officialDetail(
        first,
        `/api/${detailApi}/position/detail/${first.externalJobId}`,
      );
      const body = z.object({ code: z.literal(0), data: z.unknown() }).parse(response);
      const detail = parseJob(body.data);
      expect(detail.id).toBe(first.externalJobId);
      expect(detail.positionName).toBe(parseJob(first.raw).positionName);
      const normalized = await adapter.normalize(
        { discovered: { ...first, raw: detail }, detail: null },
        context,
      );
      expect(normalized.job.description).toContain('工作要求');
    },
    120_000,
  );
}

for (const key of Object.keys(kuaishouDefinitions) as KuaishouKey[]) {
  it.skipIf(!enabled || (!selected.has('kuaishou') && !selected.has(key)))(
    `${key} 采样分页边界并校验一条官方详情`,
    async () => {
      const site = kuaishouSite(key);
      const { first } = await sample(createKuaishouAdapter(key), site.channel, site.detail);
      const path = site.campus
        ? '/recruit/campus/e/api/v1/open/positions/find'
        : '/recruit/e/api/v1/open/position';
      const body = z
        .object({
          code: z.literal(0),
          result: z.object({
            id: z.number(),
            name: z.string().trim(),
            description: z.string().trim(),
            positionDemand: z.string().trim(),
          }),
        })
        .parse(await officialDetail(first, path));
      const raw = parseKuaishouJob(first.raw, key);
      expect(String(body.result.id)).toBe(first.externalJobId);
      expect(body.result).toMatchObject({
        name: raw.name,
        description: raw.description,
        positionDemand: raw.positionDemand,
      });
    },
    120_000,
  );
}
