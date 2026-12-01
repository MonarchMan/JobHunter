import { definePlatform } from '../definition.js';

/** 前程无忧的稳定身份、显示名称及允许的连接参数。 */
export const job51Definition = definePlatform({
  label: '前程无忧',
  baseUrl: 'https://www.51job.com',
  entryUrl: 'https://we.51job.com/pc/search',
  sourceId: '018f0000-0000-7000-8300-000000000003',
  taskLabel: '前程无忧',
  connectionModes: [{ mode: 'http', accepts: ['entry', 'search', 'target'] }],
  supportsCity: false,
  supportsResume: false,
});
