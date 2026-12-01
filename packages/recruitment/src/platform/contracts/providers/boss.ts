import { definePlatform } from '../definition.js';

/** BOSS 直聘的稳定身份、显示名称及允许的连接参数。 */
export const bossDefinition = definePlatform({
  label: 'BOSS 直聘',
  baseUrl: 'https://www.zhipin.com/web/geek/jobs',
  entryUrl: 'https://www.zhipin.com/web/geek/jobs',
  sourceId: '018f0000-0000-7000-8300-000000000001',
  taskLabel: 'BOSS 平台浏览',
  connectionModes: [
    { mode: 'browser', accepts: ['entry', 'search', 'target'] },
    { mode: 'http', accepts: ['entry', 'target'] },
  ],
  supportsCity: false,
  supportsResume: true,
});
