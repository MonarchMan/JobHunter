import { describe, expect, it } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import type { DiscoverContext } from '@jobhunter/recruitment/source-contracts';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { smartAutoIndustryPackage } from '../../src/sources/catalog/industries/smart-auto.js';

const { registry } = createFirstPartySourceComposition([smartAutoIndustryPackage]);
const id = 'faf7c402-4cb9-4163-a244-80528ead9894';

/** 通过真实目录装配，模拟社招展开卡片和校园摘要。标题中的极氪不代表招聘主体。 */
async function read(key: string, employer: string): Promise<unknown[]> {
  const { adapter, config } = registry.resolve(key, {});
  const campus = key === 'geely.intern';
  const title = '平台开发工程师-极氪院';
  const base = campus
    ? 'https://app.mokahr.com/campus-recruitment/geely/78436/'
    : 'https://app.mokahr.com/social-recruitment/geely/102042/';
  const detailUrl = base + '#/job/' + id;
  const context: DiscoverContext<unknown> = {
    sourceId: parseId('018f0000-0000-7000-8000-000000008233', 'JobSource'),
    companyId: parseId('018f0000-0000-7000-8000-000000000823', 'Company'),
    requestId: 'group',
    config,
    timeoutMs: 30000,
    signal: new AbortController().signal,
    cursor: null,
    http: { request: () => Promise.reject(Error('Unexpected HTTP request')) },
    page: {
      snapshot: () => Promise.reject(Error('Unexpected snapshot')),
      collect(request) {
        const detail = request.url === detailUrl;
        if (!detail) {
          const department = key === 'zeekr.social' ? '1928800' : '1912645';
          expect(request.url).toBe(
            base + '#/jobs?department%5B0%5D=' + department + '&page=1&pageSize=50',
          );
        }
        const expandedCard = {
          title,
          url: detailUrl,
          headers: campus ? ['实习', '杭州市'] : [employer, '全职', '杭州市'],
          description: campus ? null : '平台研发',
        };
        const body = {
          id,
          title,
          description: '独立详情',
          metadata: { 职位性质: '实习' },
          headerFields: [employer],
          headerLocations: ['杭州市'],
        };
        const records = detail ? [body] : [{ id, expandedCard }];
        return Promise.resolve({
          coverage: 'complete',
          pages: [{ page: 1, url: request.url, capturedAt: 1, hasNext: false, total: 1, records }],
        });
      },
    },
  };
  const results: unknown[] = [];
  for await (const event of adapter.discover(context)) {
    if (event.type === 'job') results.push(await adapter.fetchDetail?.(event.job, context));
  }
  return results;
}

describe('吉利集团招聘主体隔离', () => {
  it.each([
    ['geely.social', '吉利汽车集团', '平台研发'],
    ['zeekr.social', '极氪科技集团', '平台研发'],
    ['geely.intern', '吉利汽车集团', '独立详情'],
  ])('%s 按部门限定入口，校验卡片或详情', async (key, department, description) => {
    expect(await read(key, department)).toEqual([
      expect.objectContaining({ department, description }),
    ]);
  });

  it.each([
    ['geely.social', '极氪科技集团'],
    ['zeekr.social', '吉利汽车集团'],
    ['geely.intern', '其他公司'],
  ])('%s 拒绝串入其他主体的职位', async (key, other) => {
    await expect(read(key, other)).rejects.toMatchObject({ category: 'parse_changed' });
  });
});
