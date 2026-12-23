/** 官网同步统一目标页长，由来源配置策略与飞书、北森共享适配器使用。 */
export const officialSyncPageSize = 100;

/** 需生成有效配置的物理来源。部分逻辑渠道覆盖多个入口，按适配器键列出。 */
const configurableVariants: Readonly<Record<string, readonly string[]>> = {
  alibaba: ['intern', 'campus', 'social'],
  baidu: ['intern', 'campus', 'social'],
  bilibili: ['intern', 'campus', 'social'],
  bytedance: ['intern', 'campus', 'social'],
  dewu: ['intern', 'campus', 'social'],
  didi: ['intern'],
  huawei: ['intern', 'campus', 'social'],
  jd: ['intern', 'campus', 'social'],
  kuaishou: ['intern', 'intern.campus', 'campus', 'social'],
  meituan: ['intern', 'campus', 'social'],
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
  // 滴滴实习的官网客户端固定按 50 条步进，存量配置也须对齐。
  if (adapterKey === 'didi.intern') return { ...config, pageSize: 50 };
  // 百度三个渠道共用同一列表协议，21 条及以上均被官网拒绝。
  const pageSize = adapterKey.startsWith('baidu.')
    ? Math.min(officialSyncPageSize, 20)
    : officialSyncPageSize;
  return { ...config, pageSize };
}
