import { describe, expect, it } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import type {
  DiscoverContext,
  DiscoveryEvent,
  SourcePageClient,
} from '@jobhunter/recruitment/source-contracts';
import { createCatlSocialAdapter } from '../../src/sources/companies/catl/social.js';
import { catlSocialEntry } from '../../src/sources/companies/catl/catalog.js';

const id = 'd4aeea3c-bd2e-4ded-8449-4a70cfa68bed';
const detailUrl = catlSocialEntry.replace('#/jobs', '#/job/' + id);
const card = {
  title: '测试工程师',
  location: '福建·宁德市',
  description: '完整的官网职位正文',
  url: detailUrl,
};

/** 通过公开分页契约构造一张卡片，并记录缺少字段时访问的详情链接。 */
function fixture(
  expandedCard: Partial<typeof card>,
  officialDescription = '独立详情正文',
  metadata: Record<string, string> = {},
  headerFields = ['上海市'],
  hasEmbeddedBody = false,
): {
  context: DiscoverContext<{ maximumPages: number }>;
  detailReads: string[];
} {
  const detailReads: string[] = [];
  const collect: NonNullable<SourcePageClient['collect']> = (request) => {
    expect(request.mokaExpandedCards).toBe('verify-body');
    const detail = request.url.includes('#/job/');
    if (detail) detailReads.push(request.url);
    return Promise.resolve({
      coverage: 'complete',
      pages: [
        {
          page: 1,
          url: request.url,
          capturedAt: 0,
          total: 1,
          hasNext: false,
          records: detail
            ? [
                {
                  id,
                  title: card.title,
                  description: officialDescription,
                  hasEmbeddedBody,
                  metadata,
                  headerFields,
                  headerLocations: [],
                },
              ]
            : [{ id, expandedCard }],
        },
      ],
    });
  };
  return {
    detailReads,
    context: {
      sourceId: parseId('018f0000-0000-7000-8000-000000000805', 'JobSource'),
      companyId: parseId('018f0000-0000-7000-8000-000000000264', 'Company'),
      requestId: 'fixture',
      config: { maximumPages: 1 },
      timeoutMs: 30000,
      signal: new AbortController().signal,
      cursor: null,
      http: { request: () => Promise.reject(Error('Unexpected request')) },
      page: { collect, snapshot: () => Promise.reject(Error('Unexpected snapshot')) },
    },
  };
}

describe('宁德时代社招展开卡片', () => {
  it.each(['厦门', ''])('回查正文时优先采用官方工作地，人数保留为缺少地点', async (city) => {
    const { context, detailReads } = fixture(
      { ...card, description: '' },
      '独立详情正文',
      { 工作地点: city },
      ['3'],
    );
    const adapter = createCatlSocialAdapter();
    const events: DiscoveryEvent[] = [];
    for await (const event of adapter.discover(context)) events.push(event);
    const [event] = events;
    if (event?.type !== 'job' || !adapter.fetchDetail) throw Error('Missing discovered job');
    expect(await adapter.fetchDetail(event.job, context)).toMatchObject({
      locations: city ? [city] : [],
      description: '独立详情正文',
    });
    expect(detailReads).toEqual([detailUrl]);
  });
  it.each(['\n', '暂无', '待定', '待完善', '--'])(
    '仅在独立详情确认该职位无官方正文后记录跳过',
    async (body) => {
      const { context, detailReads } = fixture({ ...card, description: body }, body);
      const events: DiscoveryEvent[] = [];
      for await (const event of createCatlSocialAdapter().discover(context)) events.push(event);
      expect(events[0]).toMatchObject({
        type: 'job',
        job: {
          externalJobId: id,
          skip: { reason: 'missing_official_body', recruitmentCategory: 'social' },
        },
      });
      expect(detailReads).toEqual([detailUrl]);
    },
  );
  it.each([
    [card, card.description, card.location, 0],
    [
      { ...card, description: '参与待完善流程设计，暂无海外出差要求。' },
      '参与待完善流程设计，暂无海外出差要求。',
      card.location,
      0,
    ],
    [{ ...card, location: '' }, '独立详情正文', '上海市', 1],
    [{ ...card, description: '' }, '独立详情正文', '上海市', 1],
    [{ ...card, url: 'https://example.com/other' }, '独立详情正文', '上海市', 1],
  ] as const)(
    '从可核对身份的完整卡片读正文，缺字段或链接不一致时回详情',
    async (input, description, city, calls) => {
      const adapter = createCatlSocialAdapter();
      const { context, detailReads } = fixture(input);
      const events: DiscoveryEvent[] = [];
      for await (const item of adapter.discover(context)) events.push(item);
      const [event] = events;
      if (event?.type !== 'job' || !adapter.fetchDetail) throw Error('Missing discovered job');
      expect(await adapter.fetchDetail(event.job, context)).toMatchObject({
        externalJobId: id,
        detailUrl,
        description,
        locations: [city],
        recruitmentCategory: 'social',
      });
      expect(detailReads).toEqual(calls ? [detailUrl] : []);
    },
  );
  it('正文存在附件时不把占位文字作为职位描述或已确认缺正文', async () => {
    const { context } = fixture({ ...card, description: '暂无' }, '暂无', {}, [], true);
    const adapter = createCatlSocialAdapter();
    const events: DiscoveryEvent[] = [];
    for await (const event of adapter.discover(context)) events.push(event);
    const [event] = events;
    if (event?.type !== 'job' || !adapter.fetchDetail) throw Error('Missing discovered job');
    expect(event.job.skip).toBeUndefined();
    await expect(adapter.fetchDetail(event.job, context)).rejects.toThrow(/no verified text/);
  });
});
