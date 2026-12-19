import { describe, expect, it } from 'vitest';
import { parseId } from '@jobhunter/common/domain';
import type { DiscoverContext } from '@jobhunter/recruitment/source-contracts';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { bankingIndustryPackage } from '../../src/sources/catalog/industries/banking.js';

const banking = createFirstPartySourceComposition([bankingIndustryPackage]);

describe('银行招聘门户', () => {
  it('仅开放已核实的实习分区，信用卡中心使用独立招聘主体', () => {
    expect(banking.packages[0]?.enabledByDefault).toBe(false);
    expect(
      banking.registry
        .keys()
        .filter((key) => key.endsWith('.intern'))
        .sort(),
    ).toEqual(['ghbank.intern', 'gzcb.intern', 'smbccn.intern', 'tzbank.intern']);
    expect(banking.registry.resolve('citiccard.social', {}).metadata.company.name).toBe(
      '中信银行信用卡中心',
    );
  });

  it('校招按官网分区识别，保留真实发布机构并拒绝跨分区详情', async () => {
    const { adapter, config } = banking.registry.resolve('hxb.campus', {});
    const row = {
      postId: 'ab12',
      postName: '算法实习生',
      recruitType: 1,
      company: '合成银行科技公司',
      department: '研发中心',
      workPlaceStr: '北京市',
    };
    let detailType = 1;
    const context: DiscoverContext<unknown> = {
      companyId: parseId('018f0000-0000-7000-8000-000000000555', 'Company'),
      sourceId: parseId('018f0000-0000-7000-8000-000000002016', 'JobSource'),
      requestId: 'banking-fixture',
      cursor: null,
      config,
      timeoutMs: 1000,
      signal: new AbortController().signal,
      http: {
        request: (request) => {
          expect(request.url).toContain('/SU645b0d18bef57c0907e9fbc8?');
          const detail = request.url.includes('/listPositionDetail/');
          const params = new URLSearchParams(request.body);
          if (detail) expect(params.get('postId')).toBe('ab12');
          else expect(params.get('recruitType')).toBe('1');
          const data = detail
            ? { ...row, recruitType: detailType, workContent: '开发和测试算法。' }
            : { pageForm: { pageData: [row], currentPage: 1, pageSize: 12, dataCount: 1 } };
          return Promise.resolve({
            status: 200,
            headers: new Headers(),
            url: request.url,
            body: { state: '200', type: 'success', data } as never,
          });
        },
      },
    };
    const jobs = [];
    for await (const event of adapter.discover(context)) {
      if (event.type === 'job') jobs.push(event.job);
    }
    const discovered = jobs[0];
    if (!discovered || !adapter.fetchDetail) throw new Error('缺少校招样本或详情读取器');
    const detail = await adapter.fetchDetail(discovered, context);
    const { job } = await adapter.normalize({ discovered, detail }, context);
    expect(job).toMatchObject({
      recruitmentCategory: 'campus',
      department: '合成银行科技公司 / 研发中心',
      title: '算法实习生',
    });
    detailType = 2;
    await expect(adapter.fetchDetail(discovered, context)).rejects.toMatchObject({
      category: 'parse_changed',
    });
  });
});
