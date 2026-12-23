import { describe, expect, it } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import type {
  DiscoverContext,
  SourceHttpRequest,
  SourceHttpResponse,
  SourcePageClient,
  DiscoveryEvent,
} from '@jobhunter/recruitment/source-contracts';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { createMokaAdapter } from '../../src/sources/shared/moka/runtime.js';
import { shotoIds } from '../../src/sources/companies/shoto/runtime.js';
import { parseZttCampus } from '../../src/sources/companies/ztt/campus.js';
import { parseHyperstrongCampus } from '../../src/sources/companies/hyperstrong/campus.js';
import { createCatlCampusAdapter } from '../../src/sources/companies/catl/campus.js';
import { createSungrowSocialAdapter } from '../../src/sources/companies/sungrow/runtime.js';
import { campaignJobId } from '../../src/sources/shared/official-portal/51job-campaign.js';
import {
  campusCampaign,
  portalDetail,
  portalIds,
  shotoList,
} from '../fixtures/new-energy-public-portals.js';

/** 使用生产适配器与隔离浏览器快照，不发送网络请求。 */
const adapter = createMokaAdapter(
  { slug: 'sample', name: '样本公司' },
  'sample.campus',
  'campus',
  'https://example.com/campus-recruitment/sample/123#/jobs?department=123',
  '材料公司',
);
function context(
  collect: NonNullable<SourcePageClient['collect']>,
): DiscoverContext<{ maximumPages: number }> {
  return {
    config: { maximumPages: 3 },
    sourceId: parseId('018f0000-0000-7000-8000-000000000801', 'JobSource'),
    companyId: parseId('018f0000-0000-7000-8000-000000000260', 'Company'),
    requestId: 'sample',
    signal: new AbortController().signal,
    timeoutMs: 100,
    cursor: null,
    http: { request: () => Promise.reject(Error('Unexpected HTTP')) },
    page: { collect, snapshot: () => Promise.reject(Error('Unexpected snapshot')) },
  };
}

describe('新能源公开招聘门户', () => {
  it('企业列表按各自协议发送统一页长并接受空终页', async () => {
    const { registry } = createFirstPartySourceComposition();
    for (const key of [
      'welion.social',
      'chilwee.campus',
      'chilwee.social',
      'greelto.campus',
      'greelto.social',
      'greelto.social.staff',
    ]) {
      const { adapter: source, config } = registry.resolve(key, {});
      const ctx = context(() => Promise.reject(Error('Unexpected browser request')));
      const events: DiscoveryEvent[] = [];
      const http = {
        request<T>(request: SourceHttpRequest) {
          const params = new URL(request.url).searchParams;
          let body: unknown;
          if (key === 'welion.social') {
            expect(params.get('size')).toBe('100');
            body = { code: 0, data: [], meta: { total: 0, more: false, size: 100 } };
          } else if (key.startsWith('chilwee.')) {
            expect(params.get('pageSize')).toBe('100');
            body = { code: 200, total: 0, rows: [] };
          } else {
            expect(JSON.parse(request.body ?? '{}')).toMatchObject({ page: 1, pageSize: 100 });
            body = { status: 200, data: { page: 1, records: 0, rows: [] } };
          }
          return Promise.resolve({
            status: 200,
            url: request.url,
            headers: new Headers(),
            body,
          } as SourceHttpResponse<T>);
        },
      };
      for await (const event of source.discover({ ...ctx, config, http })) events.push(event);
      expect(events.at(-1), key).toMatchObject({ coverage: 'complete', pages: 1 });
    }
  });

  it('读到下一页按钮禁用才完成，保留筛选参数、实际发现数和重复诊断', async () => {
    const ctx = context((request) => {
      const params = new URLSearchParams(new URL(request.url).hash.split('?')[1]);
      expect(params.get('department')).toBe('123');
      const number = Number(params.get('page'));
      return Promise.resolve({
        coverage: 'complete',
        pages: [
          {
            page: number,
            url: request.url,
            total: 9,
            capturedAt: 0,
            records: (number === 1 ? [portalIds[0]] : [...portalIds]).map((id) => ({ id })),
            hasNext: number === 1,
          },
        ],
      });
    });
    const events: DiscoveryEvent[] = [];
    for await (const event of adapter.discover(ctx)) events.push(event);
    expect(events.at(-1)).toMatchObject({
      type: 'complete',
      coverage: 'complete',
      pages: 2,
      discoveredCount: 2,
      diagnostics: { duplicateIds: 1, expectedCount: 9, absenceReliable: false },
    });
  });
  it('以真实详情城市及用工类型入库，拒绝其他集团成员', async () => {
    const read = (headerFields: string[]): ReturnType<typeof context> =>
      context((request) =>
        Promise.resolve({
          coverage: 'complete',
          pages: [
            {
              url: request.url,
              page: 1,
              total: 1,
              capturedAt: 0,
              records: [{ ...portalDetail, headerFields }],
            },
          ],
        }),
      );
    const job = { externalJobId: portalIds[0], sourceUrl: 'https://example.com', raw: {} };
    if (!adapter.fetchDetail) throw new Error('Required detail reader missing.');
    expect(await adapter.fetchDetail(job, read(['材料公司']))).toMatchObject({
      locations: ['合肥'],
      recruitmentCategory: 'internship',
      department: '材料公司',
    });
    await expect(adapter.fetchDetail(job, read(['其他公司']))).rejects.toThrow(/employer/);
  });
  it('CMS 变更和可执行脚本都不能伪装为正常空职位表', () => {
    expect(shotoIds(shotoList)).toEqual(['234-567']);
    expect(() => shotoIds('<div>网页异常</div>')).toThrow();
    expect(parseZttCampus('var jobs = [];')).toEqual({ records: [], total: null, hasNext: false });
    expect(() => parseZttCampus('var jobs = []; execute();')).toThrow();
  });
  it.each([
    { description: ' 暂无 ', hasEmbeddedBody: false, missing: true },
    { description: '暂无', hasEmbeddedBody: undefined, missing: true },
    { description: '目前暂无经验要求，负责电池测试。', hasEmbeddedBody: false, missing: false },
    { description: '暂无', hasEmbeddedBody: true, missing: false },
    { description: ' 新增 ', hasEmbeddedBody: false, missing: true },
    { description: '新增', hasEmbeddedBody: true, missing: false },
    { description: '新增设备调试', hasEmbeddedBody: false, missing: false },
    { description: '11', hasEmbeddedBody: false, missing: true },
    { description: '11', hasEmbeddedBody: true, missing: false },
    { description: '11 名工程师', hasEmbeddedBody: false, missing: false },
  ])(
    'Moka 区分完整占位、正文句子和附件 $description / $hasEmbeddedBody',
    async ({ description, hasEmbeddedBody, missing }) => {
      const url = new URL('#/job/' + portalIds[0], adapter.metadata.canonicalEntryUrl).href;
      const job = { externalJobId: portalIds[0], sourceUrl: url, raw: {} };
      const ctx = context((request) =>
        Promise.resolve({
          coverage: 'complete',
          pages: [
            {
              url: request.url,
              page: 1,
              total: 1,
              capturedAt: 0,
              records: [
                {
                  ...portalDetail,
                  description,
                  ...(hasEmbeddedBody === undefined ? {} : { hasEmbeddedBody }),
                },
              ],
            },
          ],
        }),
      );
      if (!adapter.fetchDetail) throw new Error('Required detail reader missing.');
      const detail = await adapter.fetchDetail(job, ctx);
      const result = adapter.normalize({ discovered: job, detail }, ctx);
      if (hasEmbeddedBody) {
        await expect(result).rejects.toThrow(/embedded content/);
      } else {
        const normalized = await result;
        expect(normalized.missingOfficialBody === true).toBe(missing);
        expect(normalized.job.description).toBe(description.trim());
      }
    },
  );
  it('宁德时代校招合并四专题的同一 UUID，保留首个官网详情并识别未完成的专题', async () => {
    const campus = createCatlCampusAdapter();
    const ctx = context((request) => {
      const url = new URL(request.url);
      const phd = url.pathname.endsWith('/142992');
      const records = url.hash.startsWith('#/job/')
        ? [portalDetail]
        : (phd ? [...portalIds] : [portalIds[0]]).map((id) => ({ id }));
      return Promise.resolve({
        coverage: 'complete',
        pages: [
          {
            url: request.url,
            page: 1,
            total: records.length,
            hasNext: false,
            capturedAt: 0,
            records,
          },
        ],
      });
    });
    const events: DiscoveryEvent[] = [];
    for await (const event of campus.discover({ ...ctx, config: { maximumPages: 4 } }))
      events.push(event);
    const jobs = events.filter((event) => event.type === 'job');
    expect(jobs).toHaveLength(2);
    const first = jobs[0]?.job;
    if (!first || !campus.fetchDetail) throw new Error('Missing campus job.');
    expect(first.raw).toMatchObject({ portals: ['global', 'phd', 'ctp', 'technical'] });
    expect(first.sourceUrl).toContain('/148948#/job/');
    expect((await campus.fetchDetail(first, ctx)).sourcePrivateJson).toEqual({
      portals: ['global', 'phd', 'ctp', 'technical'],
    });
    expect(events.at(-1)).toMatchObject({
      coverage: 'complete',
      discoveredCount: 2,
      diagnostics: { duplicateIds: 3, absenceReliable: true },
    });
    const partial: DiscoveryEvent[] = [];
    for await (const event of campus.discover({ ...ctx, config: { maximumPages: 2 } }))
      partial.push(event);
    expect(partial.at(-1)).toMatchObject({
      coverage: 'partial',
      diagnostics: { absenceReliable: false, reason: 'maximum_pages_reached' },
    });
  });
  it.each([
    { headerFields: ['广东·深圳市 上海市', '6'], locations: ['广东·深圳市', '上海市'] },
    { headerFields: ['200'], locations: [] },
  ])(
    '从标题首栏读取城市，招聘人数不填入地点 $headerFields',
    async ({ headerFields, locations }) => {
      const headline = createMokaAdapter(
        { slug: 'sample', name: '样本公司' },
        'sample.campus',
        'campus',
        'https://example.com/campus-recruitment/sample/123#/jobs',
        undefined,
        true,
      );
      const read = context((request) =>
        Promise.resolve({
          coverage: 'complete',
          pages: [
            {
              url: request.url,
              page: 1,
              total: 1,
              capturedAt: 0,
              records: [{ ...portalDetail, metadata: {}, headerFields }],
            },
          ],
        }),
      );
      if (!headline.fetchDetail) throw new Error('Required detail reader missing.');
      const detail = await headline.fetchDetail(
        {
          externalJobId: portalIds[0],
          sourceUrl: 'https://example.com',
          raw: {},
        },
        read,
      );
      expect(detail.locations).toEqual(locations);
    },
  );
  it('校招专题只读取岗位数组并校验投递账户，保留同名职位的独立编号', () => {
    const ids = parseHyperstrongCampus(campusCampaign).records.map((row) =>
      campaignJobId(new URL(row.attr3), '8011511'),
    );
    expect(ids).toEqual(['101', '102']);
    expect(() =>
      campaignJobId(
        new URL('https://xyz.51job.com/external/apply.aspx?jobid=101&ctmid=1'),
        '8011511',
      ),
    ).toThrow(/employer/);
    expect(() => parseHyperstrongCampus('var joblist = execute();')).toThrow();
  });
  it.each([
    [
      '参与广州客户拓展。\n工作地点：广东（广州、深圳）、上海（浦东）',
      ['广东（广州、深圳）', '上海（浦东）'],
    ],
    ['对接广东、福建的客户，并收集客户工作地点：上海。', []],
    ['工作地点：--', []],
  ] as const)('阳光社招只从独立地点字段补全工作地 %s', async (description, locations) => {
    const social = createSungrowSocialAdapter();
    const id = portalIds[0];
    const detailUrl = social.metadata.canonicalEntryUrl.replace('#/jobs', '#/job/' + id);
    const result = await social.normalize(
      {
        discovered: { externalJobId: id, sourceUrl: detailUrl, raw: {} },
        detail: {
          externalJobId: id,
          title: '测试岗位',
          description,
          detailUrl,
          locations: [],
          recruitmentCategory: 'social',
        },
      },
      context(() => Promise.reject(new Error('Unexpected browser'))),
    );
    expect(result.job.locations).toEqual(locations);
  });
});
