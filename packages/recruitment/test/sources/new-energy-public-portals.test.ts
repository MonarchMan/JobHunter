import { describe, expect, it } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import type {
  DiscoverContext,
  DiscoveredJob,
  SourcePageCollection,
  SourcePageClient,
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
import { offlineSources, readDiscovery } from './offline-http.js';
import { createCatlSocialAdapter } from '../../src/sources/companies/catl/social.js';
import { catlSocialEntry } from '../../src/sources/companies/catl/catalog.js';

/** 合成一页列表或详情，显式给出末页标记，以区分分页中断与零条结果。 */
function singlePage(
  url: string,
  records: Record<string, unknown>[],
): Promise<SourcePageCollection> {
  return Promise.resolve({
    coverage: 'complete',
    pages: [{ url, page: 1, total: records.length, hasNext: false, capturedAt: 0, records }],
  });
}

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
  const offline = offlineSources(createFirstPartySourceComposition());
  it.each([
    'welion.social',
    'chilwee.campus',
    'chilwee.social',
    'greelto.campus',
    'greelto.social',
    'greelto.social.staff',
  ])('%s 按协议发送统一页长并接受空终页', async (key) => {
    const ctx = offline.context(key, (request) => {
      const params = new URL(request.url).searchParams;

      if (key === 'welion.social') {
        expect(params.get('size')).toBe('100');
        return { code: 0, data: [], meta: { total: 0, more: false, size: 100 } };
      } else if (key.startsWith('chilwee.')) {
        expect(params.get('pageSize')).toBe('100');
        return { code: 200, total: 0, rows: [] };
      } else {
        expect(JSON.parse(request.body ?? '{}')).toMatchObject({ page: 1, pageSize: 100 });
        return { status: 200, data: { page: 1, records: 0, rows: [] } };
      }
    });
    const { complete } = await offline.discover(key, ctx);
    expect(complete).toMatchObject({ coverage: 'complete', pages: 1 });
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
    const { complete } = await readDiscovery(adapter, ctx);
    expect(complete).toMatchObject({
      type: 'complete',
      coverage: 'complete',
      pages: 2,
      discoveredCount: 2,
      diagnostics: { duplicateIds: 1, expectedCount: 9, absenceReliable: false },
    });
  });
  it('以真实详情城市及用工类型入库，拒绝其他集团成员', async () => {
    const read = (headerFields: string[]): ReturnType<typeof context> =>
      context(({ url }) => singlePage(url, [{ ...portalDetail, headerFields }]));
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
      const ctx = context(({ url }) =>
        singlePage(url, [
          {
            ...portalDetail,
            description,
            ...(hasEmbeddedBody === undefined ? {} : { hasEmbeddedBody }),
          },
        ]),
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
      return singlePage(request.url, records);
    });
    const { jobs, complete } = await readDiscovery(campus, { ...ctx, config: { maximumPages: 4 } });
    expect(jobs).toHaveLength(2);
    const first = jobs[0];
    if (!first || !campus.fetchDetail) throw new Error('Missing campus job.');
    expect(first.raw).toMatchObject({ portals: ['global', 'phd', 'ctp', 'technical'] });
    expect(first.sourceUrl).toContain('/148948#/job/');
    expect((await campus.fetchDetail(first, ctx)).sourcePrivateJson).toEqual({
      portals: ['global', 'phd', 'ctp', 'technical'],
    });
    expect(complete).toMatchObject({
      coverage: 'complete',
      discoveredCount: 2,
      diagnostics: { duplicateIds: 3, absenceReliable: true },
    });
    const partial = await readDiscovery(campus, { ...ctx, config: { maximumPages: 2 } });
    expect(partial.complete).toMatchObject({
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
      const read = context(({ url }) =>
        singlePage(url, [{ ...portalDetail, metadata: {}, headerFields }]),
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
describe('宁德时代社招展开卡片', () => {
  const id = 'd4aeea3c-bd2e-4ded-8449-4a70cfa68bed';
  const detailUrl = catlSocialEntry.replace('#/jobs', '#/job/' + id);
  const card = {
    title: '测试工程师',
    location: '福建·宁德市',
    description: '完整的官网职位正文',
    url: detailUrl,
  };

  /** 通过公开分页契约构造一张卡片，并记录缺少字段时访问的详情链接。 */

  async function fixture(
    expandedCard: Partial<typeof card>,
    officialDescription = '独立详情正文',
    metadata: Record<string, string> = {},
    headerFields = ['上海市'],
    hasEmbeddedBody = false,
  ): Promise<{ detailReads: string[]; job: DiscoveredJob; detail: () => Promise<unknown> }> {
    const detailReads: string[] = [];
    const ctx = context(({ url, mokaExpandedCards }) => {
      expect(mokaExpandedCards).toBe('verify-body');
      const body = {
        id,
        title: card.title,
        description: officialDescription,
        hasEmbeddedBody,
        metadata,
        headerFields,
        headerLocations: [],
      };
      if (!url.includes('#/job/')) return singlePage(url, [{ id, expandedCard }]);
      detailReads.push(url);
      return singlePage(url, [body]);
    });
    const adapter = createCatlSocialAdapter();
    const {
      jobs: [job],
    } = await readDiscovery(adapter, ctx);
    const fetchDetail = adapter.fetchDetail;
    if (!job || !fetchDetail) throw new Error('Missing discovered job');
    return { job, detailReads, detail: () => fetchDetail(job, ctx) };
  }
  it.each(['厦门', ''])('回查正文时优先采用官方工作地，人数保留为缺少地点', async (city) => {
    const { detail, detailReads } = await fixture(
      { ...card, description: '' },
      '独立详情正文',
      { 工作地点: city },
      ['3'],
    );
    expect(await detail()).toMatchObject({
      locations: city ? [city] : [],
      description: '独立详情正文',
    });
    expect(detailReads).toEqual([detailUrl]);
  });
  it.each(['\n', '暂无', '待定', '待完善', '--'])(
    '仅在独立详情确认该职位无官方正文后记录跳过',
    async (body) => {
      const { job, detailReads } = await fixture({ ...card, description: body }, body);
      expect(job).toMatchObject({
        externalJobId: id,
        skip: { reason: 'missing_official_body', recruitmentCategory: 'social' },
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
      const { detail, detailReads } = await fixture(input);
      expect(await detail()).toMatchObject({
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
    const { job, detail } = await fixture({ ...card, description: '暂无' }, '暂无', {}, [], true);
    expect(job.skip).toBeUndefined();
    await expect(detail()).rejects.toThrow(/no verified text/);
  });
});
