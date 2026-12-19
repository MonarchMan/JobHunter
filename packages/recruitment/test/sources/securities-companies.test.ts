import { describe, expect, it } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import { AdapterRegistry, type DiscoverContext } from '@jobhunter/recruitment/source-contracts';
import { companySourceMember as csc108 } from '../../src/sources/companies/csc108/catalog.js';
import { companySourceMember as guosen } from '../../src/sources/companies/guosen/catalog.js';
import { companySourceMember as cicc } from '../../src/sources/companies/cicc/catalog.js';
import { createProtocolRuntime } from '../../src/sources/catalog/protocol-runtime.js';
import { manufacturingFixtures } from '../fixtures/smart-manufacturing.js';

const registry = new AdapterRegistry();
for (const register of Object.values(createProtocolRuntime(cicc).adapters)) register(registry);

describe('券商招聘门户', () => {
  it('中信建投不将人才库视为职位，国信证券实习与校招分区独立', () => {
    expect(csc108.protocol.portals.map((portal) => portal.categories)).toEqual([['2'], ['1']]);
    const channels = guosen.protocol.portals.map(({ channel, categories }) => [
      channel,
      categories,
    ]);
    expect(channels).toEqual([
      ['intern', ['3']],
      ['campus', ['2']],
      ['social', ['1']],
    ]);
  });

  it('中金公司暑期实习和校招只有人工入口，项目实习仍有公开来源', () => {
    const [intern, campus] = cicc.catalog;
    expect(intern?.channel.links?.['summer-intern']?.url).toBe(
      'https://cicc.zhiye.com/custom/summer',
    );
    expect(campus?.channel.links?.['campus-jobs']?.url).toBe(
      'https://cicc.zhiye.com/custom/campus',
    );
    expect(campus?.sources).toEqual([]);
    expect(registry.keys().toSorted()).toEqual(['cicc.intern', 'cicc.social']);
  });

  it.each([
    ['intern', 'project', '3', 'internship'],
    ['social', 'social', '1', 'social'],
  ])('中金公司 %s 按定制门户读取列表，保留官方详情 UUID', async (key, path, category, expected) => {
    const { adapter } = registry.resolve(`cicc.${key}`, {});
    const row = { ...manufacturingFixtures.beisen, CategoryId: category };
    const context: DiscoverContext<unknown> = {
      companyId: parseId('018f0000-0000-7000-8000-000000000616', 'Company'),
      sourceId: parseId('018f0000-0000-7000-8000-000000002248', 'JobSource'),
      requestId: 'securities-fixture',
      signal: new AbortController().signal,
      config: {},
      timeoutMs: 1000,
      cursor: null,
      http: {
        request: (request) => {
          expect(JSON.parse(request.body ?? '{}')).toMatchObject({
            Category: [category],
            PortalId: '1bb97a43-1bb9-42c2-b5c6-19ddc82c0cb9',
          });
          return Promise.resolve({
            status: 200,
            headers: new Headers(),
            url: request.url,
            body: { Code: 200, Count: 1, Data: [row] } as never,
          });
        },
      },
    };
    expect(adapter.metadata.canonicalEntryUrl).toBe(`https://cicc.zhiye.com/custom/${path}`);
    const jobs = [];
    for await (const event of adapter.discover(context)) {
      if (event.type !== 'job') continue;
      const { job } = await adapter.normalize({ discovered: event.job, detail: null }, context);
      jobs.push([job.recruitmentCategory, job.detailUrl]);
    }
    expect(jobs).toEqual([[expected, `https://cicc.zhiye.com/${key}/detail?jobAdId=${row.Id}`]]);
  });
});
