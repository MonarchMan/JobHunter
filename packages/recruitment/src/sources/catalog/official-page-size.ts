/** 官网同步统一目标页长，由来源配置策略和列表适配器共用。 */
export const officialSyncPageSize = 100;

/** Moka jobs/v2 拒绝超过 50 条的请求，公开职位页也使用这一容量。 */
export const mokaPageSize = Math.min(officialSyncPageSize, 50);

/** 拼多多校园列表固定按十条翻页。 */
export const pinduoduoPageSize = Math.min(officialSyncPageSize, 10);

/** 需生成有效配置的物理来源。部分逻辑渠道覆盖多个入口，按适配器键列出。 */
const configurableVariants: Readonly<Record<string, readonly string[]>> = {
  alibaba: ['intern', 'campus', 'social'],
  baidu: ['intern', 'campus', 'social'],
  bilibili: ['intern', 'campus', 'social'],
  bytedance: ['intern', 'campus', 'social'],
  ctrip: ['intern', 'campus', 'social'],
  dewu: ['intern', 'campus', 'social'],
  didi: ['intern', 'campus', 'campus.elite', 'social'],
  huawei: ['intern', 'campus', 'social'],
  jd: ['intern', 'campus', 'social'],
  kuaishou: ['intern', 'intern.campus', 'campus', 'social'],
  meituan: ['intern', 'campus', 'social'],
  mihoyo: ['intern', 'campus', 'social'],
  netease: ['intern', 'campus.internet', 'campus.games', 'campus.leihuo', 'social'],
  oppo: ['intern', 'campus', 'social'],
  pinduoduo: ['intern', 'campus'],
  qihoo360: ['intern', 'campus'],
  tencent: ['intern', 'campus', 'social'],
  ths: ['intern', 'campus', 'social'],
  vivo: ['intern', 'campus', 'social'],
  xiaohongshu: ['intern', 'campus', 'social'],
  xiaomi: ['intern', 'campus', 'social'],
};
const configurableAdapters = new Set(
  Object.entries(configurableVariants).flatMap(([company, variants]) =>
    variants.map((variant) => `${company}.${variant}`),
  ),
);

/** 给新建及存量官网配置注入有效页长；站点限制和其余配置继续保留。 */
export function withOfficialSyncPageSize(
  adapterKey: string,
  config: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>>;
export function withOfficialSyncPageSize(adapterKey: string, config: unknown): unknown;
export function withOfficialSyncPageSize(adapterKey: string, config: unknown): unknown {
  if (
    !configurableAdapters.has(adapterKey) ||
    !config ||
    typeof config !== 'object' ||
    Array.isArray(config)
  )
    return config;
  // 滴滴社招使用独立协议，仅实习与校招门户受 Moka 上限约束。
  if (adapterKey.startsWith('didi.') && adapterKey !== 'didi.social')
    return { ...config, pageSize: mokaPageSize };
  // 拼多多即使请求 100 条也按每页 10 条前进，不能把首批当成短页。
  if (adapterKey.startsWith('pinduoduo.')) return { ...config, pageSize: pinduoduoPageSize };
  // 百度三个渠道共用同一列表协议，21 条及以上均被官网拒绝。
  const pageSize = adapterKey.startsWith('baidu.')
    ? Math.min(officialSyncPageSize, 20)
    : officialSyncPageSize;
  return { ...config, pageSize };
}
