export { BossHttpSession } from './boss/boss.js';
export { CdpConnectionManager } from './browser/cdp-connection.js';
export {
  LiepinRecommendationHttpSession,
  type LiepinRecommendationTemplate,
} from './liepin/liepin.js';
export { Job51HttpSession, type Job51RequestTemplate } from './job51/job51.js';
export { ZhilianSearchHttpSession, type ZhilianSearchTemplates } from './zhilian/zhilian-search.js';
export { BossCdpSessionProvider } from './boss/plugin.js';
export { ZhilianCdpSessionProvider } from './zhilian/plugin.js';
export { Job51CdpSessionProvider } from './job51/plugin.js';
export { LiepinCdpSessionProvider } from './liepin/plugin.js';
export { builtinPlatformPlugins } from './registry.js';
export {
  ZhilianCampusHttpSession,
  type ZhilianCampusRequestTemplate,
} from './zhilian/zhilian-recommend.js';
export {
  ZhilianCampusSelectionSession,
  parseZhilianCampusDetail,
  type ZhilianCampusSelection,
} from './zhilian/zhilian.js';
export type { BrowserCookie } from './browser/cookies.js';
export { cookieHeaderForUrl } from './boss/cookies.js';
