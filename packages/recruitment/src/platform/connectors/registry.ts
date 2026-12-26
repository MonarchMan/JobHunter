import { BossCdpSessionProvider } from './boss/plugin.js';
import { ZhilianCdpSessionProvider } from './zhilian/plugin.js';
import { Job51CdpSessionProvider } from './job51/plugin.js';
import { LiepinCdpSessionProvider } from './liepin/plugin.js';
import type { PlatformProviderKey, PlatformSessionProvider } from '../contracts/index.js';
import type { CdpConnectionManager } from './browser/cdp-connection.js';
import type { PlatformNetwork } from './browser/request-pacing.js';

/** 插件按需创建会话提供者；导航级等待由插件执行，避免宿主重复等待。 */
interface BuiltinPlatformPlugin {
  readonly Provider: new (options: {
    connections: CdpConnectionManager;
    requestIntervalMs: number;
    network?: PlatformNetwork;
  }) => PlatformSessionProvider;
  readonly batchPacing: 'service' | 'navigation';
}

/** 按已发布的平台键装配全部内置插件，缺失实现会在编译时报告。 */
export const builtinPlatformPlugins = {
  boss: { Provider: BossCdpSessionProvider, batchPacing: 'service' },
  zhilian: { Provider: ZhilianCdpSessionProvider, batchPacing: 'service' },
  '51job': { Provider: Job51CdpSessionProvider, batchPacing: 'service' },
  liepin: { Provider: LiepinCdpSessionProvider, batchPacing: 'navigation' },
} as const satisfies Record<PlatformProviderKey, BuiltinPlatformPlugin>;
