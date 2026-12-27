import { parseId } from '@jobhunter/common/domain';
import {
  FetchSourceHttpClient,
  type DiscoveredJob,
  type DiscoverContext,
  type DiscoveryEvent,
  type JobSourceAdapter,
} from '@jobhunter/recruitment/source-contracts';
import {
  createInlineChannelViewAdapter,
  createXiaohongshuAdapter,
  createXiaomiCampusAdapter,
  createXiaomiInternAdapter,
  createXiaomiSocialAdapter,
  createNeteaseInternAdapter,
  createNeteaseSocialAdapter,
  createAlibabaAdapter,
  createAlibabaSocialAdapter,
  createByteDanceAdapter,
  createByteDanceCampusAdapter,
  createDewuAdapter,
  createDewuSocialAdapter,
  createHuaweiAdapter,
  createHuaweiCampusAdapter,
  createMeituanInternAdapter,
  createQihoo360SocialAdapter,
  firstPartyPhysicalSourceCatalog,
} from '@jobhunter/recruitment';
import { expect, it } from 'vitest';
import { createPlaywrightSourcePageClient } from '@jobhunter/recruitment/tasks/browser-source';

const online = process.env.JOBHUNTER_ONLINE_SOURCES === '1';
const selected = new Set(
  (process.env.JOBHUNTER_BROWSER_ONLINE_SOURCE ?? '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean),
);

/** 每个渠道使用真实目录身份和独立的匿名浏览器。常规采前两页，边界检查采首、中、末页。 */
async function sample<Config, Detail>(
  adapter: JobSourceAdapter<Config, Detail>,
  input: Record<string, unknown>,
  {
    boundaries = false,
    timeoutMs = 30_000,
    browser = true,
    deadline = boundaries ? 180_000 : 120_000,
  }: { boundaries?: boolean; timeoutMs?: number; browser?: boolean; deadline?: number } = {},
): Promise<{
  context: DiscoverContext<Config>;
  jobs: DiscoveredJob[];
  first: DiscoveredJob;
  completion: Extract<DiscoveryEvent, { type: 'complete' }>;
}> {
  const { key } = adapter.metadata;
  const entry = firstPartyPhysicalSourceCatalog.find(({ source }) => source.adapterKey === key);
  if (!entry) throw new Error(`Missing physical source: ${key}`);
  const context: DiscoverContext<Config> = {
    companyId: parseId(entry.company.id, 'Company'),
    sourceId: parseId(entry.source.id, 'JobSource'),
    requestId: `${key}-browser-online-${String(Date.now())}`,
    config: adapter.configSchema.parse(input),
    cursor: null,
    signal: AbortSignal.timeout(deadline),
    timeoutMs,
    http: new FetchSourceHttpClient(),
    ...(browser
      ? {
          page: createPlaywrightSourcePageClient({
            headless: true,
            navigationTimeoutMs: timeoutMs,
            ...(boundaries ? { maximumPages: 3, pageSampling: 'first-last' } : { maximumPages: 2 }),
          }),
        }
      : {}),
  };
  const jobs: DiscoveredJob[] = [];
  let completion: Extract<DiscoveryEvent, { type: 'complete' }> | undefined;
  for await (const event of adapter.discover(context)) {
    if (event.type === 'job') jobs.push(event.job);
    if (event.type === 'complete') completion = event;
  }
  const first = jobs[0];
  if (!completion || !first) throw new Error(`No jobs or completion: ${key}`);
  expect(new Set(jobs.map((job) => job.externalJobId)).size).toBe(jobs.length);
  return { context, jobs, first, completion };
}

it.skipIf(!online || !selected.has('qihoo360'))(
  'qihoo360 采集列表并核对独立详情',
  async () => {
    const adapter = createQihoo360SocialAdapter();
    const { context, first, completion } = await sample(adapter, {}, { timeoutMs: 60_000 });
    expect(completion.coverage).toBe('complete');
    if (!adapter.fetchDetail) throw new Error('Expected official detail support.');
    const detail = await adapter.fetchDetail(first, context);
    await expect(adapter.normalize({ discovered: first, detail }, context)).resolves.toMatchObject({
      job: { recruitmentCategory: 'social', description: detail.description },
    });
  },
  130_000,
);

it.skipIf(!online || !selected.has('meituan'))(
  'meituan 初始化匿名会话并回放实习列表',
  async () => {
    const adapter = createMeituanInternAdapter();
    const { context, first, completion } = await sample(adapter, { pageSize: 100 });
    expect(completion.pages).toBeGreaterThan(0);
    const normalized = await adapter.normalize({ discovered: first, detail: null }, context);
    expect(normalized.job.recruitmentCategory).toBe('internship');
  },
  130_000,
);

for (const [slug, factory] of [
  ['alibaba', createAlibabaAdapter],
  ['bytedance', createByteDanceAdapter],
  ['bytedance-campus', createByteDanceCampusAdapter],
  ['dewu', createDewuAdapter],
  ['huawei', createHuaweiAdapter],
] as const) {
  it.skipIf(!online || !selected.has(slug))(
    `${slug} 采集前两页并验证官网详情链接`,
    async () => {
      const adapter = factory();
      const { context, first, completion } = await sample(adapter, { pageSize: 100 });
      expect(completion.coverage).not.toBe('unknown');
      expect(completion.pages).toBeGreaterThan(0);
      expect(completion.pages).toBeLessThanOrEqual(2);
      const { job } = await adapter.normalize({ discovered: first, detail: null }, context);
      expect(job.externalJobId).toBe(first.externalJobId);
      const url = new URL(job.detailUrl);
      expect(url.protocol).toBe('https:');
      expect(adapter.metadata.officialHosts).toContain(url.hostname);
      if (slug === 'bytedance-campus') expect(job.recruitmentCategory).toBe('internship');
    },
    130_000,
  );
}

for (const [slug, factory] of [
  ['alibaba-social', createAlibabaSocialAdapter],
  ['dewu-social', createDewuSocialAdapter],
  ['huawei-campus', createHuaweiCampusAdapter],
] as const) {
  it.skipIf(!online || !selected.has(slug))(
    `${slug} 校验首中末页和全部样本的招聘类别`,
    async () => {
      const adapter = factory();
      const campus = slug === 'huawei-campus';
      const { context, jobs, completion } = await sample(
        adapter,
        {
          pageSize: 100,
          ...(campus ? { recruitmentType: [] } : {}),
        },
        { boundaries: true, timeoutMs: 60_000 },
      );
      // 华为校招在职位较少时可能覆盖全量，其余两家必须验证抽样边界。
      if (campus) {
        expect(completion.pages).toBeLessThanOrEqual(3);
        if (completion.diagnostics?.reason === 'sampled_pages') {
          expect(completion.coverage).toBe('partial');
          expect(completion.pages).toBeGreaterThanOrEqual(2);
        } else expect(completion.coverage).toBe('complete');
      } else {
        expect(completion).toMatchObject({
          coverage: 'partial',
          pages: 3,
          diagnostics: { reason: 'sampled_pages' },
        });
      }
      for (const discovered of jobs) {
        const { job } = await adapter.normalize({ discovered, detail: null }, context);
        expect(job.recruitmentCategory).toBe(campus ? 'campus' : 'social');
        if (slug === 'alibaba-social') expect(job.description.length).toBeGreaterThan(0);
      }
    },
    190_000,
  );
}

/** 翻页收集完成与按上限抽样的覆盖率不同，HTTP 直取的渠道必须完整收集。 */
function checkChannel<Config>(
  slug: string,
  factory: () => JobSourceAdapter<Config, never>,
  category: 'internship' | 'campus' | 'social',
  inline = false,
): void {
  const browser = slug !== 'xiaohongshu-intern';
  const deadline = inline ? 600_000 : 180_000;
  it.skipIf(!online || !selected.has(slug))(
    `${slug} checks list boundaries and category`,
    async () => {
      const adapter = factory();
      const { context, jobs, completion } = await sample(
        adapter,
        { pageSize: 100 },
        { boundaries: true, browser, deadline, timeoutMs: 60_000 },
      );
      if (browser && completion.diagnostics?.reason === 'sampled_pages') {
        expect(completion.coverage).toBe('partial');
        expect(completion.pages).toBeGreaterThanOrEqual(2);
      } else expect(completion.coverage).toBe('complete');
      if (browser) expect(completion.pages).toBeLessThanOrEqual(3);
      for (const discovered of jobs) {
        const { job } = await adapter.normalize({ discovered, detail: null }, context);
        expect(job.recruitmentCategory).toBe(category);
        if (!inline) expect(job.description.length).toBeGreaterThan(0);
      }
    },
    deadline + 10_000,
  );
}

for (const [slug, base] of [
  ['alibaba-intern', createAlibabaAdapter],
  ['bytedance-intern', createByteDanceCampusAdapter],
  ['dewu-intern', createDewuAdapter],
  ['xiaohongshu-intern', createXiaohongshuAdapter],
] as const) {
  checkChannel(
    slug,
    () => createInlineChannelViewAdapter({ key: slug.replace('-', '.'), channel: 'intern', base }),
    'internship',
    true,
  );
}
checkChannel('xiaomi-intern', createXiaomiInternAdapter, 'internship');
checkChannel('xiaomi-campus', createXiaomiCampusAdapter, 'campus');
checkChannel('xiaomi-social', createXiaomiSocialAdapter, 'social');
checkChannel('netease-intern', createNeteaseInternAdapter, 'internship');
checkChannel('netease-social', createNeteaseSocialAdapter, 'social');
