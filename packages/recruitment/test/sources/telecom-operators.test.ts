import { describe, expect, it, vi } from 'vitest';
import type { Page } from 'playwright';
import type { SourcePageCollectionRequest } from '@jobhunter/recruitment/source-contracts';
import { normalizeJobTaxonomy } from '../../src/domain/job/taxonomy.js';
import { createFirstPartySourceComposition } from '../../src/sources/catalog/default-runtime.js';
import { collectCmccJobs } from '../../src/sources/companies/cmcc/browser.js';
import { parseCmccPage } from '../../src/sources/companies/cmcc/protocol.js';
import { parseMokaJob } from '../../src/sources/shared/moka/protocol.js';
import { mokaSemiconductorFixture as moka } from '../fixtures/semiconductor.js';
import { manufacturingFixtures } from '../fixtures/smart-manufacturing.js';
import { offlineSources, samplePage } from './offline-http.js';

const { context, normalized } = offlineSources(createFirstPartySourceComposition());

describe('移远通信的校园混合列表和独立社招', () => {
  it.each([
    ['quectel.intern', '实习', 'internship'],
    ['quectel.campus', '全职', 'campus'],
  ] as const)('%s 按官网工作性质区分同一个秋招项目', async (key, kind, category) => {
    const rows = await normalized(key, {
      ...context(key),
      page: samplePage((request) => {
        expect(request.url).toBe('https://app.mokahr.com/campus-recruitment/quectel/65934#/jobs');
        return ['实习', '全职'].map((commitment) =>
          parseMokaJob(
            {
              ...moka,
              orgId: 'quectel',
              title: commitment + '技术支持',
              commitment,
              projectFolder: { name: '秋招' },
              id: commitment === kind ? moka.id : manufacturingFixtures.id,
            },
            key,
          ),
        );
      }),
    });
    expect(rows).toMatchObject([{ title: kind + '技术支持', recruitmentCategory: category }]);
  });

  const row = { id: '1004', name: '基带工程师', jobTypeName: '技术类' };
  const social = {
    ...row,
    type: '2',
    recruitmentType: '社会招聘',
    areaName: '上海/常州',
    modifyTime: '2026-11-01 00:00:00',
    releaseTime: '2026-10-30',
    requirements: null,
  };
  const list = { total: 1, size: 100, current: 1, records: [social] };

  it('社招详情补齐任职要求，保留所有招聘城市且只写入一个编号', async () => {
    const key = 'quectel.social';
    const jobs = await normalized(
      key,
      context(key, (request) => {
        if (request.url === 'https://talent.quectel.com/api/recruitment/official/open/job/list') {
          expect(JSON.parse(String(request.body))).toMatchObject({
            pageNumber: 1,
            pageSize: 100,
            type: '2',
            addressIdList: [],
          });
          return { code: 0, success: true, data: list };
        }
        expect(request.url).toBe(
          'https://talent.quectel.com/api/recruitment/official/open/job/detail/1004',
        );
        return {
          code: 0,
          success: true,
          data: {
            ...row,
            description: '<p>负责硬件开发</p>',
            requirements: '<p>具备基带研发经验</p>',
            areaInfos: [{ areaName: '上海' }, { areaName: '常州' }],
          },
        };
      }),
    );
    expect(jobs).toMatchObject([
      {
        externalJobId: '1004',
        locations: ['常州', '上海'],
        publishedAt: Date.parse('2026-10-29T16:00:00Z'),
        detailUrl: 'https://talent.quectel.com/pos-detail?id=1004&jobAddrId=1004&type=2',
      },
    ]);
    expect(jobs[0]?.description).toContain('具备基带研发经验');
  });

  it.each([
    ['2026-10-15', Date.parse('2026-10-14T16:00:00Z')],
    ['2026-02-30', null],
    [null, null],
  ] as const)('社招读取发布日期 %s，不使用修改时间', async (releaseTime, expected) => {
    const key = 'quectel.social';
    const ctx = context(key, ({ url }) => ({
      code: 0,
      success: true,
      data: url.endsWith('/list')
        ? { ...list, records: [{ ...social, releaseTime: null }] }
        : { ...row, releaseTime, description: '硬件开发', requirements: '具备研发经验' },
    }));
    const jobs = await normalized(key, ctx);
    expect(jobs[0]?.publishedAt).toBe(expected);
  });

  it('拒绝与社招摘要不一致的详情编号', async () => {
    const key = 'quectel.social';
    const ctx = context(key, ({ url }) => ({
      code: 0,
      success: true,
      data: url.endsWith('/list')
        ? list
        : { ...row, id: '1005', description: '内容', requirements: '要求' },
    }));
    await expect(normalized(key, ctx)).rejects.toThrow('Quectel social detail differs');
  });
});

describe('中国电信的集团渠道与单位校验', () => {
  const row = {
    PostId: 135,
    PostName: '通信系统研究员/研究工程师',
    OrgName: '研究院',
    ReleaseTime: '2026-10-25',
    WorkPlace: '上海市、南京市',
  };
  const detail = {
    name: row.PostName,
    OrgName: row.OrgName,
    ReleaseTime: row.ReleaseTime,
    workPlace: row.WorkPlace,
    EducationName: '博士研究生',
    workConcet: '开展通信系统研究<br>负责验证',
    serviceCondition: '具备专业背景',
  };
  it.each([
    ['chinatelecom.intern', 12, '实习生招聘', 'internship'],
    ['chinatelecom.campus', 1, '校园招聘', 'campus'],
  ] as const)('%s 统一按类型读取全集团，使用官网检索链接', async (key, type, label, category) => {
    const jobs = await normalized(
      key,
      context(key, (request) => {
        const params = new URLSearchParams(String(request.body));
        expect(params.get('recruitType')).toBe(String(type));
        if (request.url.endsWith('/position/list')) {
          expect(params.get('rowSize')).toBe('100');
          expect(params.get('org')).toBe('');
          expect(params.get('workPlace')).toBe('');
          return {
            code: '00',
            status: 1,
            data: {
              rowIndex: 1,
              rowSize: 100,
              rowCount: 1,
              details: [{ ...row, RecruitType: type, RecruitTypeName: label }],
            },
          };
        }
        expect(request.url).toBe(
          'https://wejob.chinatelecom.com.cn/wt/TELE/web/mode400/position/detail',
        );
        expect(params.get('postId')).toBe('135');
        return { code: '00', status: 1, data: detail };
      }),
    );
    expect(jobs).toMatchObject([
      {
        title: row.PostName,
        department: '研究院',
        recruitmentCategory: category,
        educationText: '博士研究生',
        locations: ['南京市', '上海市'],
        publishedAt: Date.parse('2026-10-24T16:00:00Z'),
      },
    ]);
    const url = jobs[0]?.detailUrl ?? '';
    expect(url).toContain('https://wejob.chinatelecom.com.cn/wt/TELE/web/index#/postinquiry?data=');
    const encoded = decodeURIComponent(url.split('data=')[1] ?? '').replaceAll('~2F', '/');
    expect(JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'))).toMatchObject({
      postName: row.PostName,
      type: String(type),
    });
  });

  it('详情不回显编号时，不能将其他单位发布的同名职位当作当前详情', async () => {
    const key = 'chinatelecom.campus';
    const ctx = context(key, ({ url }) => ({
      code: '00',
      status: 1,
      data: url.endsWith('/list')
        ? {
            rowIndex: 1,
            rowSize: 100,
            rowCount: 1,
            details: [{ ...row, RecruitType: 1, RecruitTypeName: '校园招聘' }],
          }
        : { ...detail, OrgName: '其他单位' },
    }));
    await expect(normalized(key, ctx)).rejects.toThrow('China Telecom detail differs');
  });
});

describe('中国移动按官网按钮翻页', () => {
  const query = {
    pageNo: 1,
    pageSize: 20,
    key: '',
    companyId: '',
    category: '',
    subCategory: '',
    workCity: '',
    workProvince: '',
    workType: '',
    workYear: '',
    degree: '',
    publishTime: '',
  };
  const job = {
    id: '53121',
    name: '网络优化',
    company: '北京公司',
    city: '北京市',
    degree: '25',
    description: '',
    dutyCondition: '掌握网络优化方法',
    workType: '02',
    startTime: '2026-10-29',
    endTime: '2027-01-29',
  };
  it.each([
    ['cmcc.intern', 3, 'internship', job.id],
    ['cmcc.campus', 1, 'campus', manufacturingFixtures.id],
    ['cmcc.social', 2, 'social', manufacturingFixtures.id],
  ] as const)('%s 支持数字和 UUID 两类详情链接', async (key, type, category, id) => {
    const jobs = await normalized(key, {
      ...context(key),
      page: samplePage((request) => {
        expect(request.url).toBe('https://job.10086.cn/personal/job/?zpcode=0' + String(type));
        expect(request.responseShape).toBe('cmcc-jobs');
        const body = {
          code: '0000',
          data: { total: 1, jobList: [{ ...job, type: String(type), id }] },
        };
        const raw = JSON.stringify(JSON.stringify(body));
        return parseCmccPage(raw, { data: { ...query, type } }, key, 1).records;
      }),
    });
    expect(jobs).toMatchObject([
      {
        recruitmentCategory: category,
        educationText: '大学本科',
        detailUrl: 'https://job.10086.cn/personal/job/detail.html?id=' + id,
        description: '掌握网络优化方法',
        publishedAt: Date.parse('2026-10-28T16:00:00Z'),
      },
    ]);
  });

  it('只有成功响应且请求范围完整时才能采信空校招列表', () => {
    const raw = JSON.stringify({ code: '0000', data: { total: 0, jobList: [] } });
    const data = { ...query, type: 1 };
    expect(parseCmccPage(raw, { data }, 'cmcc.campus', 1)).toEqual({ records: [], total: 0 });
    for (const field of [{ type: 3 }, { pageNo: 2 }, { workCity: '北京' }, { companyId: '112' }])
      expect(() => parseCmccPage(raw, { data: { ...data, ...field } }, 'cmcc.campus', 1)).toThrow();
    expect(() => parseCmccPage(raw.replace('0000', '4000'), { data }, 'cmcc.campus', 1)).toThrow();
    expect(() => parseCmccPage('<html>', { data }, 'cmcc.campus', 1)).toThrow();
  });

  it('跟随官网下一页并按当前页码识别终页，官网总数不一致时保留职位但禁止推断下架', async () => {
    const request: SourcePageCollectionRequest = {
      sourceKey: 'cmcc.social',
      requestId: 'cmcc-fixture',
      url: 'https://job.10086.cn/personal/job/?zpcode=02',
      allowedHosts: ['job.10086.cn'],
      signal: new AbortController().signal,
      timeoutMs: 1000,
      maximumPages: 3,
      maximumResponseBytes: 10000,
      pageSize: 20,
      minimumRequestIntervalMs: 0,
      listEndpointPath: '/job-app/job/searchJobs.do',
      responseShape: 'cmcc-jobs',
    };
    const click = vi.fn();
    const control = {
      first: () => control,
      locator: () => control,
      waitFor: vi.fn(),
      click,
      evaluateAll: () => 2,
    };
    let pageNo = 0;
    const page = {
      goto: vi.fn(),
      url: () => request.url,
      locator: () => control,
      waitForResponse() {
        pageNo++;
        const data = { total: 1, jobList: [{ ...job, type: '2', id: String(pageNo) }] };
        return {
          status: () => 200,
          headers: () => ({}),
          body: () => Buffer.from(JSON.stringify({ code: '0000', data })),
          request: () => ({ postDataJSON: () => ({ data: { ...query, type: 2, pageNo } }) }),
        };
      },
    } as unknown as Page;
    await expect(
      collectCmccJobs(page, { ...request, sourceKey: 'cmcc.campus' }, {}),
    ).rejects.toThrow('CMCC public list identity differs');
    const result = await collectCmccJobs(page, request, {});
    expect(click).toHaveBeenCalledOnce();
    expect(result.coverage).toBe('complete');
    expect(result.pages.map((item) => item.hasNext)).toEqual([true, false]);
    expect(result.diagnostics).toMatchObject({ absenceReliable: false, discoveredCount: 2 });
  });
});

describe('通信模组、无线网络与运营商专业方向', () => {
  it.each([
    ['基带工程师(J12761)', '研发', '基带研发'],
    ['基带实习生', '研发', '基带研发'],
    ['BSP 软件实习生', '研发', 'BSP开发'],
    ['5G核心网研发工程师', '研发', '核心网研发'],
    ['算网开发', '研发', '算力网络开发'],
    ['通信系统研究员/研究工程师', '研发', '通信系统研发'],
    ['无线网络优化工程师', '运营', '无线网络优化'],
    ['云网运维工程师', '运营', '云网运维'],
    ['终端测试工程师（杭州）', '测试', '通信终端测试'],
    ['神经网络优化工程师', '其他', null],
    ['器件工程师（TQC-基带方向）', '其他', null],
    ['基带研发质量工程师', '质量', null],
    ['通信终端测试产品经理', '产品', '产品经理'],
    ['核心网售前解决方案经理', '销售', null],
  ])('%s 不按产品或组织名称推断研发方向', (title, jobFamily, jobSubfamily) => {
    expect(normalizeJobTaxonomy(title)).toEqual({ jobFamily, jobSubfamily });
  });
});
