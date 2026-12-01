import { definePlatform } from '../definition.js';

/** 智联招聘的稳定身份、显示名称及允许的连接参数。 */
export const zhilianDefinition = definePlatform({
  label: '智联招聘',
  baseUrl: 'https://www.zhaopin.com',
  entryUrl: 'https://www.zhaopin.com/jobs',
  sourceId: '018f0000-0000-7000-8300-000000000002',
  taskLabel: '智联平台浏览',
  connectionModes: [{ mode: 'http', accepts: ['search', 'target'] }],
  supportsCity: true,
  supportsResume: false,
});
