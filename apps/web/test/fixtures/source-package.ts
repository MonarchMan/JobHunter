import { type IndustrySourcePackage } from '@jobhunter/recruitment/catalog-data';

/** 浏览器隔离夹具的公司插件，播种和 Web 装配共用身份，不豁免来源校验。 */
export const browserSourcePackage: IndustrySourcePackage = {
  key: 'browser-fixture',
  version: '0.1.0',
  industry: '测试',
  companies: [
    {
      key: 'browser-fixture-tencent',
      catalog: [
        {
          company: {
            id: '018f0000-0000-7000-8f00-000000000101',
            slug: 'browser-fixture-tencent',
            name: '腾讯校招',
            aliases: [],
            industry: '测试',
            sizeTag: 'other',
          },
          channel: {
            id: '018f0000-0000-7000-8f00-000000000102',
            slug: 'browser-fixture-tencent-campus',
            type: 'campus',
            links: {
              campus: {
                label: '样本校招公告',
                url: 'https://example.org/campus',
                expiresAt: '2099-01-01T00:00:00+08:00',
              },
            },
            enabledByDefault: true,
            supportNote: null,
          },
          sources: [
            {
              id: '018f0000-0000-7000-8f00-000000000201',
              slug: 'browser-fixture-tencent-campus',
              adapterKey: 'fake.campus',
              recruitmentType: 'campus',
              baseUrl: 'https://careers.tencent.com/campus',
              config: {},
              coverageRole: 'required',
              enabledByDefault: true,
              supportStatus: 'supported',
              supportNote: null,
              defaultRateLimit: { requestsPerMinute: 12, burst: 1 },
            },
          ],
        },
      ],
    },
  ],
};
