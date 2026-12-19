import { describe, expect, it } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import { AdapterRegistry, type DiscoverContext } from '@jobhunter/recruitment/source-contracts';
import { createProtocolRuntime } from '../../src/sources/catalog/protocol-runtime.js';
import { companySourceMember as h3c } from '../../src/sources/companies/h3c/catalog.js';
import { companySourceMember as eoptolink } from '../../src/sources/companies/eoptolink/catalog.js';
import { companySourceMember as haige } from '../../src/sources/companies/haige/catalog.js';
import { companySourceMember as cudt } from '../../src/sources/companies/cudt/catalog.js';
import { companySourceMember as sunwave } from '../../src/sources/companies/sunwave/catalog.js';
import { companySourceMember as xztechai } from '../../src/sources/companies/xztechai/catalog.js';
import { manufacturingFixtures } from '../fixtures/smart-manufacturing.js';

const registry = new AdapterRegistry();
for (const member of [h3c, eoptolink, haige, cudt])
  for (const register of Object.values(createProtocolRuntime(member).adapters)) register(registry);

describe('通信招聘门户', () => {
  it.each([
    ['h3c', 'campus', '2', '4'],
    ['eoptolink', 'social', '1', '4'],
    ['haige', 'campus', '2', '5'],
    ['cudt', 'social', '1', '6'],
  ])('%s 合并普通类别与专项类别并保留专项详情链接', async (slug, channel, main, special) => {
    const adapter = registry.resolve(`${slug}.${channel}`, {}).adapter;
    const row = { ...manufacturingFixtures.beisen, CategoryId: special };
    const context: DiscoverContext<unknown> = {
      companyId: parseId('018f0000-0000-7000-8000-000000000450', 'Company'),
      sourceId: parseId('018f0000-0000-7000-8000-000000001601', 'JobSource'),
      requestId: 'telecom-fixture',
      cursor: null,
      config: {},
      timeoutMs: 1000,
      signal: new AbortController().signal,
      http: {
        request: (request) => {
          expect(request.url).toBe(`https://${slug}.zhiye.com/api/Jobad/GetJobAdPageList`);
          expect(JSON.parse(request.body ?? '{}')).toMatchObject({ Category: [main, special] });
          return Promise.resolve({
            status: 200,
            url: request.url,
            headers: new Headers(),
            body: { Code: 200, Count: 1, Data: [row] } as never,
          });
        },
      },
    };
    const jobs = [];
    for await (const event of adapter.discover(context)) {
      if (event.type === 'job') {
        const { job } = await adapter.normalize({ discovered: event.job, detail: null }, context);
        jobs.push([job.recruitmentCategory, job.detailUrl]);
      }
    }
    expect(jobs).toEqual([
      [channel, `https://${slug}.zhiye.com/${special}/detail?jobAdId=${row.Id}`],
    ]);
  });

  it('仅为官方实习分区开放实习渠道', () => {
    expect(sunwave.catalog.find(({ channel }) => channel.type === 'intern')?.sources).toEqual([]);
    expect(xztechai.protocol.portals.find(({ channel }) => channel === 'intern')).toMatchObject({
      route: 'intern',
      categories: ['3'],
    });
  });
});
