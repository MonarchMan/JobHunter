'use client';
import { useState, type ReactElement } from 'react';
import type { UsageReport } from '@jobhunter/common/usage';
import styles from './usage.module.css';

/** 趋势图不携带各时间桶的账单细项，只读取坐标和当前指标需要的聚合字段。 */
export interface UsageChartBucket {
  at: number;
  total: Pick<
    UsageReport['total'],
    'tokens' | 'requests' | 'cost' | 'cacheRead' | 'cacheInput' | 'unknownTokens'
  >;
}

const shanghaiDateOptions = {
  timeZone: 'Asia/Shanghai',
  month: '2-digit',
  day: '2-digit',
} as const;
const shanghaiDay = new Intl.DateTimeFormat('zh-CN', shanghaiDateOptions);
const shanghaiHour = new Intl.DateTimeFormat('zh-CN', {
  ...shanghaiDateOptions,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const compactAxis = new Intl.NumberFormat('zh-CN', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

export type UsageMetric = 'tokens' | 'requests' | 'cost' | 'hitRate';

/** 时间桶趋势图；按钮支持键盘聚焦和触屏读取精确值。 */
export function UsageChart({
  report,
  chartStyle,
  metric,
  onSelect,
  selectedAt,
}: {
  report: Pick<UsageReport, 'filters' | 'interval'> & { buckets: UsageChartBucket[] };
  chartStyle: 'bar' | 'area';
  metric: UsageMetric;
  onSelect: (at: number) => void;
  selectedAt: number | undefined;
}): ReactElement {
  const [active, setActive] = useState<number | null>(null);
  const currency = report.filters.currency;
  /** 成本由统计服务统一换算，币种切换不改变请求与 Tokens。 */
  const value = (total: UsageChartBucket['total']): number | null => {
    if (metric === 'hitRate')
      return total.cacheInput ? (total.cacheRead / total.cacheInput) * 100 : null;
    if (
      metric === 'tokens' &&
      total.requests > 0 &&
      total.unknownTokens === total.requests &&
      total.tokens === 0
    )
      return null;
    return total[metric];
  };
  const labels = { tokens: 'Tokens', requests: '请求', cost: '成本', hitRate: '缓存命中率' };
  const peak =
    metric === 'hitRate'
      ? 100
      : Math.max(metric === 'cost' ? 100 : 1, ...report.buckets.map((b) => value(b.total) ?? 0));
  const step = Math.pow(10, Math.floor(Math.log10(peak)));
  const maximum = Math.ceil(peak / step) * step;
  const format = (value: number): string =>
    metric === 'cost'
      ? `${currency === 'USD' ? '$' : '¥'}${(value / 1000000).toFixed(4)}`
      : metric === 'hitRate'
        ? value.toFixed(1) + '%'
        : value.toLocaleString('zh-CN');
  const axisValue = (amount: number): string => {
    if (metric === 'cost')
      return (
        (currency === 'USD' ? '$' : '¥') +
        (amount / 1_000_000).toLocaleString('zh-CN', { maximumFractionDigits: 7 })
      );
    return metric === 'hitRate' ? format(amount) : compactAxis.format(amount);
  };
  const display = (total: UsageChartBucket['total']): string =>
    value(total) === null ? '—' : format(value(total) ?? 0);
  const dateFormatter =
    report.filters.range === 'today' || report.filters.range === '24h' ? shanghaiHour : shanghaiDay;
  const date = (at: number): string => dateFormatter.format(at);
  const selected = active === null ? null : report.buckets[active];
  // 未知量把曲线分段。水平控制切线使每段单调并在峰谷处平滑衔接。
  const segments: { x: number; y: number }[][] = [];
  let segment: { x: number; y: number }[] = [];
  report.buckets.forEach((bucket, index) => {
    const amount = value(bucket.total);
    if (amount === null) {
      segment = [];
      return;
    }
    if (!segment.length) segments.push(segment);
    segment.push({
      x: ((index + 0.5) / report.buckets.length) * 1000,
      y: 180 - (amount / maximum) * 180,
    });
  });
  return (
    <section className={styles.chart} aria-label="使用趋势">
      <div className={styles.heading}>
        <h2>
          {labels[metric]} ·{' '}
          {report.interval === 3600000
            ? '按小时'
            : report.interval === 86400000
              ? '按天'
              : '每 ' + String(report.interval / 86400000) + ' 天'}
        </h2>
      </div>
      <div className={styles.chartBody}>
        <div className={styles.yAxis}>
          <span>{axisValue(maximum)}</span>
          <span>{axisValue(maximum / 2)}</span>
          <span>0</span>
        </div>
        <div
          className={styles.plot}
          onMouseLeave={() => {
            setActive(null);
          }}
        >
          {chartStyle === 'area' && (
            <svg
              className={styles.lineChart}
              viewBox="0 0 1000 180"
              preserveAspectRatio="none"
              aria-label="曲线面积图"
            >
              {segments.map((points) => {
                const [first, ...rest] = points;
                if (!first) return null;
                let last = first;
                if (points.length === 1)
                  return (
                    <circle key={first.x} cx={first.x} cy={first.y} r="3" fill="currentColor" />
                  );
                const commands: (number | string)[] = ['M', first.x, first.y];
                for (const point of rest) {
                  const mid = (last.x + point.x) / 2;
                  commands.push('C', mid, last.y, mid, point.y, point.x, point.y);
                  last = point;
                }
                const line = commands.join(' ');
                return (
                  <g key={first.x}>
                    <path
                      d={[line, 'L', last.x, 180, 'L', first.x, 180, 'Z'].join(' ')}
                      fill="currentColor"
                      opacity=".15"
                    />
                    <path
                      d={line}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      vectorEffect="non-scaling-stroke"
                    />
                  </g>
                );
              })}
            </svg>
          )}
          {selected ? (
            <div
              className={styles.tooltip}
              aria-live="polite"
              style={{
                left: `${String(Math.min(75, Math.max(2, ((active ?? 0) / report.buckets.length) * 100)))}%`,
              }}
            >
              <strong>{date(selected.at)}</strong>
              <div>
                <span className={styles.legend}>
                  <i />
                  {labels[metric]}
                </span>
                <span>{display(selected.total)}</span>
              </div>
            </div>
          ) : null}
          {report.buckets.map((bucket, index) => (
            <button
              type="button"
              key={bucket.at}
              className={styles.barSlot}
              onMouseEnter={() => {
                setActive(index);
              }}
              onFocus={() => {
                setActive(index);
              }}
              aria-pressed={selectedAt === bucket.at}
              onBlur={() => {
                setActive(null);
              }}
              onClick={() => {
                setActive(index);
                onSelect(bucket.at);
              }}
              aria-label={`${date(bucket.at)} ${labels[metric]} ${display(bucket.total)}`}
            >
              {value(bucket.total) !== null &&
                (chartStyle === 'bar' ? (
                  <span
                    className={styles.bar}
                    style={{ height: String(((value(bucket.total) ?? 0) / maximum) * 100) + '%' }}
                  />
                ) : active === index ? (
                  <span
                    className={styles.linePoint}
                    style={{ bottom: String(((value(bucket.total) ?? 0) / maximum) * 100) + '%' }}
                  />
                ) : null)}
            </button>
          ))}
        </div>
      </div>
      <div className={styles.axis}>
        {report.buckets
          .filter(
            (_, index) =>
              index % Math.max(1, Math.ceil(report.buckets.length / 7)) === 0 ||
              index === report.buckets.length - 1,
          )
          .map((bucket) => (
            <span key={bucket.at}>{date(bucket.at)}</span>
          ))}
      </div>
    </section>
  );
}
