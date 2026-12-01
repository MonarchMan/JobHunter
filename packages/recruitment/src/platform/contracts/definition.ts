import type { ExtensionPresentation } from '../../contracts/extensions.js';

/** 官网传输模式及选择连接上下文的方式。 */
export const platformModes = ['http', 'browser'] as const;
/** 命令行、队列和连接器共用的传输方式。 */
export type PlatformMode = (typeof platformModes)[number];
/** 连接时使用官网入口、搜索条件或指定标签。 */
type ConnectionKind = 'entry' | 'search' | 'target';
/** 单个模式允许的入口参数组合。 */
export interface ConnectionMode {
  readonly mode: PlatformMode;
  readonly accepts: readonly ConnectionKind[];
}

/** 插件的纯描述；首个模式为默认模式。 */
interface PlatformDefinition {
  readonly version: string;
  readonly extension: ExtensionPresentation;
  label: string;
  taskLabel: string;
  baseUrl: string;
  entryUrl: string;
  sourceId: string;
  connectionModes: readonly [ConnectionMode, ...ConnectionMode[]];
  supportsCity: boolean;
  supportsResume: boolean;
}

/** 派生展示和连接器共用的模式列表，保留插件声明的默认模式与字面量类型。 */
export function definePlatform<const Definition extends PlatformDefinition>(
  input: Definition,
): Definition & {
  readonly modes: readonly [
    Definition['connectionModes'][0]['mode'],
    ...Definition['connectionModes'][number]['mode'][],
  ];
} {
  const [first, ...others] = input.connectionModes;
  return { ...input, modes: [first.mode, ...others.map(({ mode }) => mode)] as const };
}
