import { z } from 'zod';

/** 启用偏好只保存非默认变更及会话代次。 */
export const extensionPreferenceKey = 'recruitment.extensions';
export const activationSchema = z.record(
  z.string(),
  z.object({ enabled: z.boolean(), epoch: z.number().int().nonnegative() }).strict(),
);

/** Web 写入绝对目标值；只接受当前宿主白名单中的稳定键。 */
export const extensionMutationSchema = z
  .object({ id: z.string().min(1).max(200), enabled: z.boolean() })
  .strict();
/** 客户端刷新只需要开关状态与尚未结束的停用操作。 */
export const extensionStatesSchema = z.array(
  z.object({ id: z.string(), enabled: z.boolean(), stopping: z.boolean() }),
);

/** 插件按稳定媒体键声明本插件 media 目录内的文件名。 */
export interface ExtensionPresentation {
  readonly description: string;
  readonly media?: Readonly<Record<string, string>>;
}

/** 官网来源列表的隐藏集合；共享条目须在全部行业归属停用后才加入。 */
export interface IndustrySourceVisibility {
  readonly blockedSources: ReadonlySet<string>;
  readonly blockedChannels: ReadonlySet<string>;
}

/** 所有页面使用同一逻辑地址；具体文件由宿主按插件扫描顺序选择。 */
export function pluginMediaUrl(key: string): string {
  return `/plugin-media/${encodeURIComponent(key)}`;
}
