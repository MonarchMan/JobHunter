import { describe, expect, it } from 'vitest';
import type { DiscoverContext } from '@jobhunter/recruitment/source-contracts';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { smartAutoIndustryPackage } from '../../src/sources/catalog/industries/smart-auto.js';
import { offlineSources, samplePage } from './offline-http.js';

const runtime = createFirstPartySourceComposition([smartAutoIndustryPackage]);
const { registry } = runtime;
const offline = offlineSources(runtime);
const id = 'faf7c402-4cb9-4163-a244-80528ead9894';

/** 通过真实目录装配，模拟社招展开卡片和校园摘要。标题中的极氪不代表招聘主体。 */
async function read(key: string, employer: string): Promise<unknown[]> {
  const { adapter } = registry.resolve(key, {});
  const campus = key === 'geely.intern';
  const title = '平台开发工程师-极氪院';
  const base = campus
    ? 'https://app.mokahr.com/campus-recruitment/geely/78436/'
    : 'https://app.mokahr.com/social-recruitment/geely/102042/';
  const detailUrl = base + '#/job/' + id;
  const context: DiscoverContext<unknown> = {
    ...offline.context(key),
    page: samplePage((request) => {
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

      return detail ? [body] : [{ id, expandedCard }];
    }),
  };
  const { jobs } = await offline.discover(key, context);
  const { fetchDetail } = adapter;
  if (!fetchDetail) throw new Error('缺少详情读取器');
  return Promise.all(jobs.map((job) => fetchDetail(job, context)));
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
