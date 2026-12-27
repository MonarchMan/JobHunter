import { collectDiscovery } from '@jobhunter/recruitment/source-contracts';
import { describe, expect, it } from 'vitest';
import {
  createPinduoduoAdapter,
  pinduoduoConfigSchema,
  type PinduoduoListResponse,
} from '../../src/sources/index.js';
import {
  checkSource,
  createContext,
  expectAccessBlocked,
  sampleClient,
  readSample,
} from './offline-http.js';

const config = pinduoduoConfigSchema.parse({ pageSize: 10 });
const fixture = (await readSample('pinduoduo/intern-page-1.json')) as PinduoduoListResponse;

const context = createContext('pinduoduo.intern', config, () => sampleClient(() => fixture));

describe('Pinduoduo campus intern source adapter', () => {
  const adapter = createPinduoduoAdapter();

  it('使用实际十条步长，在每一页保留职位类别并集', async () => {
    const requests: unknown[] = [];
    const sample = fixture.result.list[0];
    if (!sample) throw Error('缺少拼多多职位样本');
    const ctx = context(
      sampleClient((request) => {
        requests.push(JSON.parse(request.body ?? '{}'));
        const list = Array.from({ length: requests.length === 1 ? 10 : 1 }, (_, i) => ({
          ...sample,
          job: 'general',
          id: String(requests.length * 10 + i),
        }));
        return { ...fixture, result: { total: 11, list } };
      }),
    );
    const jobList = ['storage', 'general'];
    const result = await collectDiscovery(
      adapter.discover({
        ...ctx,
        config: pinduoduoConfigSchema.parse({ pageSize: 100 }),
        categoryIds: jobList,
      }),
    );
    expect(result.ids).toHaveLength(11);
    expect(requests).toEqual([1, 2].map((page) => ({ page, pageSize: 10, t: null, jobList })));
    expect(adapter.categoryId?.({ ...sample, job: 'general' })).toBe('general');
  });

  it('实习列表校验共享发现契约、职位字段与官网地址', async () => {
    const { job, complete } = await checkSource(
      createPinduoduoAdapter,
      context(),
      ['8999575e-951d-43ad-b262-2abb1a920787', 'c1fe33d8-c73e-46e5-9fae-8163c9d9b4ce'],
      fixture,
    );
    expect(complete).toMatchObject({ coverage: 'complete', discoveredCount: 2, pages: 1 });
    expect(job).toMatchObject({
      externalJobId: fixture.result.list[0]?.id,
      title: 'HR实习生',
      employmentType: '实习',
      locations: ['上海市'],
    });
    expect(job.detailUrl).toContain('/campus/intern/detail?positionId=');
  });
  it('classifies access-blocked responses without masking them', () =>
    expectAccessBlocked(adapter, context));
});
