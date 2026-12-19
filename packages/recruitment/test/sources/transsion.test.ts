import { parseId } from '@jobhunter/common/domain';
import {
  AdapterRegistry,
  type DiscoverContext,
  type SourceHttpRequest,
  type SourceHttpResponse,
} from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it } from 'vitest';
import { createProtocolRuntime } from '../../src/sources/catalog/protocol-runtime.js';
import { companySourceMember } from '../../src/sources/companies/transsion/catalog.js';
import { manufacturingFixtures } from '../fixtures/smart-manufacturing.js';

const registry = new AdapterRegistry();
for (const register of Object.values(createProtocolRuntime(companySourceMember).adapters))
  register(registry);

/** 模拟传音北森返回，复用相同标题验证招聘类别、兼职性质和职类编码彼此独立。 */
function context(
  channel: string,
  categories: readonly string[],
  requests: SourceHttpRequest[],
): DiscoverContext<unknown> {
  const [source] =
    companySourceMember.catalog.find((row) => row.channel.type === channel)?.sources ?? [];
  if (!source) throw new Error('缺少传音渠道');
  const data = categories.map((CategoryId) => ({
    ...manufacturingFixtures.beisen,
    Id: '00000000-0000-4000-8000-00000000000' + CategoryId,
    JobAdName: '算法工程师',
    CategoryId,
    ClassificationOne: CategoryId === '6' ? null : '算法类',
    Kind: CategoryId === '6' ? '兼职' : CategoryId === '3' ? '实习' : '全职',
  }));
  return {
    companyId: parseId('018f0000-0000-7000-8000-000000000803', 'Company'),
    sourceId: parseId(source.id, 'JobSource'),
    requestId: 'transsion-list',
    timeoutMs: 1000,
    signal: new AbortController().signal,
    config: {},
    cursor: null,
    http: {
      request<T>(request: SourceHttpRequest): Promise<SourceHttpResponse<T>> {
        requests.push(request);
        return Promise.resolve({
          status: 200,
          headers: new Headers(),
          url: request.url,
          body: { Code: 200, Count: data.length, Data: data } as T,
        });
      },
    },
  };
}

describe('传音官网招聘（CEH-002）', () => {
  it.each([
    ['intern', ['3'], ['intern'], 'internship'],
    ['campus', ['2', '4', '5', '6'], ['campus', '4', '5', '6'], 'campus'],
    ['social', ['1'], ['social'], 'social'],
  ] as const)('%s 校验招聘分区和详情地址', async (channel, ids, routes, category) => {
    const { adapter } = registry.resolve('transsion.' + channel, {});
    const requests: SourceHttpRequest[] = [];
    const ctx = context(channel, ids, requests);
    const jobs = [];
    for await (const event of adapter.discover(ctx)) {
      if (event.type !== 'job') continue;
      const { job } = await adapter.normalize({ discovered: event.job, detail: null }, ctx);
      expect(job.recruitmentCategory).toBe(category);
      expect(job.jobFamily).toBe('研发');
      const direction = job.employmentType === '兼职' ? null : '算法类';
      expect(adapter.categoryId?.(event.job.raw)).toBe(direction);
      jobs.push(job.detailUrl);
    }
    expect(jobs).toEqual(
      routes.map(
        (route, index) =>
          `https://transsion.zhiye.com/${route}/detail?jobAdId=00000000-0000-4000-8000-00000000000${String(ids[index])}`,
      ),
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('https://transsion.zhiye.com/api/Jobad/GetJobAdPageList');
    const request: unknown = JSON.parse(requests[0]?.body ?? '{}');
    expect(request).toMatchObject({
      Category: ids,
      PortalId: '3be012d3-6898-43a5-8385-e8b221de15f6',
    });
    expect(request).toHaveProperty('DisplayFields', expect.arrayContaining(['ClassificationOne']));
  });

  it('校招响应混入实习分区时拒绝确认覆盖', async () => {
    const { adapter } = registry.resolve('transsion.campus', {});
    const events = adapter.discover(context('campus', ['3'], []));
    await expect(events[Symbol.asyncIterator]().next()).rejects.toMatchObject({
      category: 'parse_changed',
    });
  });
});
