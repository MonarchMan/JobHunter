/** 开发宿主仅用保留路径加载详情模块，各入口必须在查询记录前识别。生产环境照常校验 ID。 */
export function isDevelopmentPlaceholder(id: string): boolean {
  return process.env.NODE_ENV === 'development' && id === '_warmup';
}
