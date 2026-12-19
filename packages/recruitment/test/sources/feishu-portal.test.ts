import { describe, expect, it } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import type {
  DiscoveryEvent,
  SourceHealth,
  SourcePageCollectionPage,
  SourcePageCollectionRequest,
} from '@jobhunter/recruitment/source-contracts';
import { createFeishuChannelAdapter } from '../../src/sources/shared/feishu/adapter.js';

const entryUrl = 'https://example.jobs.feishu.cn/intern/position/list';
const redirected = 'https://example.jobs.feishu.cn/social/position/list';

/** 即使浏览器按请求入口生成了看似正确的详情链接，也须核对列表实际落地页。 */
function page(url: string, number = 1): SourcePageCollectionPage {
  return {
    url,
    page: number,
    capturedAt: 0,
    total: 1,
    records: [
      {
        id: String(number),
        title: '软件开发',
        recruit_type: null,
        job_subject: { name: { zh_cn: '暑期实习' } },
        description: '负责客户端开发',
        detailUrl: `https://example.jobs.feishu.cn/intern/position/${String(number)}/detail`,
      },
    ],
  };
}

/** 同一组样本用于流式发现和探针，探针按约定直接返回页面。 */
function fixture(
  mode: 'portal' | 'subject',
  pages: SourcePageCollectionPage[],
): {
  events: DiscoveryEvent[];
  health: () => Promise<SourceHealth>;
  discover: () => Promise<void>;
} {
  const adapter = createFeishuChannelAdapter({
    company: { slug: 'example', name: '合成企业' },
    channel: 'intern',
    entryUrl,
    ...(mode === 'portal'
      ? { portalCategory: 'internship' as const }
      : { subjects: new Map([['暑期实习', 'internship']] as const) }),
  });
  const context = {
    companyId: parseId('018f0000-0000-7000-8000-000000000121', 'Company'),
    sourceId: parseId('018f0000-0000-7000-8000-000000000300', 'JobSource'),
    requestId: 'feishu-portal',
    cursor: null,
    signal: new AbortController().signal,
    timeoutMs: 1000,
    config: adapter.configSchema.parse({}),
    http: { request: () => Promise.reject(new Error('Unexpected HTTP')) },
    page: {
      snapshot: () => Promise.reject(new Error('Unexpected snapshot')),
      async collect(request: SourcePageCollectionRequest) {
        if (request.onPage) for (const current of pages) await request.onPage(current);
        return { coverage: 'complete' as const, pages: request.onPage ? [] : pages };
      },
    },
  };
  const events: DiscoveryEvent[] = [];
  return {
    events,
    health: () => adapter.healthCheck(context),
    async discover() {
      for await (const event of adapter.discover(context)) events.push(event);
    },
  };
}

describe('飞书招聘门户归属', () => {
  it.each(['portal', 'subject'] as const)('同域跨分区中止 %s 分流且探针不报健康', async (mode) => {
    const run = fixture(mode, [page(redirected)]);
    await expect(run.discover()).rejects.toMatchObject({ category: 'parse_changed' });
    expect(run.events).toEqual([]);
    await expect(run.health()).resolves.toMatchObject({
      status: 'unhealthy',
      errorCategory: 'parse_changed',
    });
  });

  it('第二页跳转到其他分区的空列表不能作为完整覆盖', async () => {
    const run = fixture('portal', [page(entryUrl), { ...page(redirected, 2), records: [] }]);
    await expect(run.discover()).rejects.toMatchObject({ category: 'parse_changed' });
    expect(run.events.map((event) => event.type)).toEqual(['job', 'page']);
  });

  it('没有页面证据时不能把缺失响应当作空列表', async () => {
    await expect(fixture('portal', []).discover()).rejects.toMatchObject({
      category: 'parse_changed',
    });
  });

  it('保留原分区时允许列表追加筛选、页码和末尾斜杠', async () => {
    const run = fixture('subject', [page(entryUrl + '/?category=123&page=1')]);
    await run.discover();
    expect(run.events[0]).toMatchObject({ type: 'job', category: 'internship' });
    expect(run.events.at(-1)).toMatchObject({ type: 'complete', coverage: 'complete' });
    await expect(run.health()).resolves.toMatchObject({ status: 'healthy' });
  });
});
