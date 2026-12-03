import type { UsageCall } from '@jobhunter/common/usage';

/** 从该请求已经保存的微单位报价生成明细；保留原币种及零价。 */
export function requestPriceDetail(
  call: Pick<UsageCall, 'rates' | 'currency' | 'period'>,
): string | undefined {
  if (!call.rates) return undefined;
  const { input, output, cacheRead, cacheWrite, cacheWrite1h } = call.rates;
  const format = (rate: number | null | undefined): string =>
    rate == null ? '—' : String(rate / 1_000_000);
  const period = { peak: '忙时', 'off-peak': '闲时', fixed: '', unknown: '时段未知' }[call.period];
  return [
    call.currency + ' / 每百万 Tokens',
    period,
    '输入 ' + format(input),
    '输出 ' + format(output),
    '缓存命中 ' + format(cacheRead),
    '缓存写入 ' + format(cacheWrite),
    '一小时写入 ' + format(cacheWrite1h),
  ]
    .filter(Boolean)
    .join(' · ');
}
