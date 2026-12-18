/** 页面展示只读取纯平台目录，不引入任务命令、连接器或运行时校验库。 */
export { platformDefinitions, platformProviderKeys } from '../platform/contracts/catalog.js';
export {
  isTaskGroup,
  taskGroupLabels,
  taskIdentity,
  taskSearchMaxLength,
  type TaskGroup,
} from './task-presentation.js';

/** 图片使用同一逻辑地址，由宿主解析实际的插件资源。 */
export function pluginMediaUrl(key: string): string {
  return `/plugin-media/${encodeURIComponent(key)}`;
}
