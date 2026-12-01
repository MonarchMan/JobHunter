import { definePlatform } from '../definition.js';

/** 猎聘的稳定身份、显示名称及允许的连接参数。 */
export const liepinDefinition = definePlatform({
  label: '猎聘',
  baseUrl: 'https://www.liepin.com',
  entryUrl: 'https://c.liepin.com/',
  sourceId: '018f0000-0000-7000-8300-000000000004',
  taskLabel: '猎聘平台浏览',
  connectionModes: [
    { mode: 'browser', accepts: ['search'] },
    { mode: 'http', accepts: ['entry', 'search', 'target'] },
  ],
  supportsCity: false,
  supportsResume: false,
});
