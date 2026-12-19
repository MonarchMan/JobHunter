/** 媒体清单不允许下划线开头的键，保留此入口仅用于批量查询摘要。 */
export const pluginMediaHashKey = '_hashes';

/** 单个请求只携带有限数量的逻辑键，限制 URL 长度和并行文件检查量。 */
export const pluginMediaBatchSize = 64;
