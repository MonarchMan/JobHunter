import type { PlatformMode, ConnectionMode } from './definition.js';
import { bossDefinition } from './providers/boss.js';
import { zhilianDefinition } from './providers/zhilian.js';
import { job51Definition } from './providers/job51.js';
import { liepinDefinition } from './providers/liepin.js';

export { platformModes, type PlatformMode } from './definition.js';

/** 注册各插件的纯描述，顺序同时决定产品展示顺序。 */
export const platformDefinitions = {
  boss: bossDefinition,
  zhilian: zhilianDefinition,
  '51job': job51Definition,
  liepin: liepinDefinition,
} as const;

/** 从受信任的静态目录推导对外平台身份。 */
export type PlatformProviderKey = keyof typeof platformDefinitions;

/** 目录按产品展示顺序声明，供入口枚举及边界校验。 */
export const platformProviderKeys = Object.freeze(
  Object.keys(platformDefinitions) as PlatformProviderKey[],
);

/** 对来自路由或筛选参数的值，只接受目录自身的键。 */
export function isPlatformProviderKey(value: unknown): value is PlatformProviderKey {
  return typeof value === 'string' && Object.hasOwn(platformDefinitions, value);
}

/** CLI、任务边界和连接器均用相同的模式与上下文规则；资料词在 Worker 中才展开。 */
export function platformConnectionIssue(
  key: PlatformProviderKey,
  input: {
    readonly acquisitionMode?: PlatformMode | undefined;
    readonly targetId?: string | undefined;
    readonly search?: { readonly city: string } | undefined;
  },
  profileSearch = false,
): { reason: string; message: string } | undefined {
  const definition = platformDefinitions[key];
  const mode = input.acquisitionMode ?? definition.modes[0];
  const policy: ConnectionMode | undefined = definition.connectionModes.find(
    (rule) => rule.mode === mode,
  );
  // 1、单模式插件沿用隐式模式，避免旧调用者误以为可以切换传输。
  if (!policy || (input.acquisitionMode && definition.modes.length === 1))
    return { reason: 'search_unsupported', message: `${definition.label}不支持指定该连接模式。` };
  // 2、资料、显式查询和借用标签互斥。空城市表示不限城市，兼容已有搜索任务。
  if ((profileSearch && input.search) || (input.targetId && (profileSearch || input.search)))
    return { reason: 'query_changed', message: '个人资料、关键词和指定标签只能选择一种。' };
  if (input.search?.city && !definition.supportsCity)
    return { reason: 'search_unsupported', message: `${definition.label}不支持指定城市。` };
  const kind = input.targetId ? 'target' : input.search || profileSearch ? 'search' : 'entry';
  if (!policy.accepts.includes(kind))
    return {
      reason: kind === 'search' ? 'search_unsupported' : 'query_required',
      message:
        kind === 'search'
          ? `${definition.label}的 ${mode} 模式不支持关键词搜索。`
          : `${definition.label}的 ${mode} 模式需要提供搜索条件${policy.accepts.includes('target') ? '或指定已有标签' : ''}。`,
    };
  return undefined;
}
