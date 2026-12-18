'use client';
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { usePageSnapshot } from '../../src/client/use-page-snapshot.js';
import type { UsageSnapshot } from '../../src/server/usage-page.js';
import { useSearchParams } from 'next/navigation.js';
import { TableLink, useTableRouter } from '../components/lists/table-request.js';
import { DataTableLoading } from '../components/lists/data-table-loading.js';
import { convertUsageCost } from '@jobhunter/common/usage/currency';
import type { UsageCall, UsageTotals } from '@jobhunter/common/usage';
import { requestPriceDetail } from './request-price.js';
import { UsageChecklist } from './usage-checklist.js';
import { todayMetrics, type TodayMetric } from './usage-display.js';
import { Icon } from '../components/ui-icon.js';
import { SelectField } from '../components/forms/select-field.js';
import { RouteSelectField } from '../components/forms/route-select-field.js';
import { labelAgentKey } from '../components/status-labels.js';
import { TaskAutoRefresh, useTaskPause } from './task-auto-refresh.js';
import { NavigationLink } from '../components/layout/navigation-pending.js';
import { UsageChart, type UsageMetric } from './usage-chart.js';
import { UsageProvider } from './usage-provider.js';
import { ContextLink } from '../components/layout/context-navigation.js';
import { pricingHref } from '../../src/shared/context-navigation.js';
import styles from './usage.module.css';

const compactNumber = new Intl.NumberFormat('en', {
  notation: 'compact',
  maximumFractionDigits: 1,
});
const shanghaiLogDateTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});
const shanghaiLogTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
  hour12: false,
});

/** 未知量保持破折号，禁止将未知展示为零。 */
function number(value: number | null | undefined): string {
  return value == null ? '—' : value.toLocaleString('zh-CN');
}
/** 大计数使用紧凑格式，小计数保留千位分隔。 */
function compact(value: number | null | undefined): string {
  return value == null ? '—' : value < 10000 ? number(value) : compactNumber.format(value);
}
/** 缓存命中率按已上报输入加权，零分母不报告比率。 */
function rate(total: UsageTotals): string {
  return total.cacheInput ? `${((total.cacheRead / total.cacheInput) * 100).toFixed(1)}%` : '—';
}
/** 真实测量不加估算符号；缺失时延不能以总耗时替代。 */
function seconds(value: number | null | undefined): string {
  return value == null ? '—' : `${(value / 1000).toFixed(1)}s`;
}
/** 输出至少 100 token 才展示速度，避免极短响应的测量误差。 */
function speed(value: number | null | undefined): ReactNode {
  return value == null ? (
    '—'
  ) : (
    <>
      {value.toFixed(0)}
      <small> tok/s</small>
    </>
  );
}
const columns = [
  ['application', '应用'],
  ['provider', '供应商'],
  ['model', '模型'],
  ['cost', '成本'],
  ['input', '新增输入'],
  ['output', '输出'],
  ['cacheRead', '缓存命中'],
  ['cacheWrite', '缓存写入'],
  ['cacheRate', '命中率'],
  ['speed', '速度'],
  ['first', '首字'],
  ['duration', '总耗时'],
  ['status', '状态码'],
] as const;
const defaultColumns = [
  'application',
  'provider',
  'model',
  'input',
  'output',
  'cacheRead',
  'cost',
  'speed',
  'first',
];
const ranges = [
  { value: 'today', label: '当天' },
  { value: '24h', label: '近 24 小时' },
  { value: '7d', label: '近 7 天' },
  { value: '14d', label: '近 14 天' },
  { value: '30d', label: '近 30 天' },
  { value: 'all', label: '全部' },
];

/** 统计主视图：公共下拉框更新 URL，所有聚合与分页使用同一筛选集。 */
export function UsagePanel({
  initial,
  todayItems,
}: {
  initial: UsageSnapshot;
  todayItems: TodayMetric[];
}): ReactElement {
  const [paused] = useTaskPause();
  const { report, revision } =
    usePageSnapshot(
      'usage',
      initial.search,
      '/api/tasks/usage?' + initial.search,
      initial,
      initial.at,
      !paused,
    ).data ?? initial;
  const router = useTableRouter();
  const search = useSearchParams();
  const [expanded, setExpanded] = useState(false);
  const [metric, updateMetric] = useState<UsageMetric>('tokens');
  const [drawer, setDrawer] = useState(search.get('view') === 'settings');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (drawer && !dialog.current?.open) dialog.current?.showModal();
  }, [drawer]);
  const [preferences, setPreferences] = useState({
    chart: 'bar',
    columns: defaultColumns.join(','),
  });
  useEffect(() => {
    try {
      const savedMetric = localStorage.getItem('usage.metric');
      if (savedMetric === 'cost' || savedMetric === 'requests' || savedMetric === 'hitRate')
        updateMetric(savedMetric);
      setPreferences({
        chart: localStorage.getItem('usage.chart') ?? 'bar',
        columns: localStorage.getItem('usage.columns') ?? defaultColumns.join(','),
      });
    } catch {
      /* 隐私模式沿用 URL 偏好。 */
    }
  }, []);
  const setMetric = (key: UsageMetric): void => {
    updateMetric(key);
    try {
      localStorage.setItem('usage.metric', key);
    } catch {
      /* 本次选择在当前页面生效。 */
    }
  };
  const [summaryItems, setSummaryItems] = useState(todayItems);
  useEffect(() => {
    setSummaryItems(todayItems);
  }, [todayItems]);
  const toggleSummary = (key: TodayMetric): void => {
    const next = todayMetrics
      .map(([id]) => id)
      .filter((id) => (id === key ? !summaryItems.includes(id) : summaryItems.includes(id)));
    if (next.length > 2) return;
    setSummaryItems(next);
    document.cookie = 'usage-today=' + next.join(',') + '; Path=/; Max-Age=31536000; SameSite=Lax';
    router.refresh();
  };
  const { filters, total } = report;
  const scopeValue =
    filters.provider || filters.model ? JSON.stringify([filters.provider, filters.model]) : '';
  // 切换时段后原筛选可能没有请求，仍显示链接中选定的供应商或模型名称。
  const scopeAvailable = report.providerModels.some(
    (group) =>
      group.provider === filters.provider &&
      (!filters.model || group.models.includes(filters.model)),
  );
  const view = search.get('view') ?? 'logs';
  const currentView = ['logs', 'providers', 'models'].includes(view) ? view : 'logs';
  const visible = (search.get('columns') ?? preferences.columns).split(',');
  const chartStyle = ['line', 'area'].includes(search.get('chart') ?? preferences.chart)
    ? 'area'
    : 'bar';
  /** 显示选项沿用当前 URL 的全部筛选条件，包括外部链接传入的条件。 */
  const displayHref = (key: string, value: string): string => {
    const query = new URLSearchParams(search.toString());
    query.set(key, value);
    if (key === 'view') query.set('usagePage', '1');
    return `/tasks?${query.toString()}`;
  };
  const money = (value: number, currency: 'USD' | 'CNY', digits = 4): string =>
    `${filters.currency === 'USD' ? '$' : '¥'}${(convertUsageCost(value, currency, filters.currency, report.usdToCnyRate) / 1000000).toFixed(digits)}`;
  /** 汇总已统一换算，未知费用不作为零参与合计。 */
  const costs = (value: UsageTotals): string =>
    value.cost === null ? '—' : money(value.cost, filters.currency, 2);
  const href = (changes: Record<string, string>): string => {
    const query = new URLSearchParams({
      tab: 'usage',
      range: filters.range,
      model: filters.model,
      provider: filters.provider,
      currency: filters.currency,
      statusCode: filters.statusCode,
      ...(filters.status ? { usageStatus: filters.status } : {}),
      usagePage: String(filters.page),
      view: currentView,
      chart: chartStyle,
      columns: visible.join(','),
      ...(filters.bucket === undefined ? {} : { bucket: String(filters.bucket) }),
      ...(search.get('returnTo') ? { returnTo: search.get('returnTo') ?? '' } : {}),
      ...changes,
    });
    if (!query.get('bucket')) query.delete('bucket');
    return '/tasks?' + query.toString();
  };
  const select = (key: string, value: string): void => {
    // 图表和可见列只改变已有报告的呈现，保留筛选、页码和浏览器历史。
    if (key === 'chart' || key === 'columns') {
      try {
        localStorage.setItem('usage.' + key, value);
      } catch {
        /* URL 仍然记录本次选择。 */
      }
      setPreferences((previous) => ({ ...previous, [key]: value }));
      window.history.replaceState(null, '', displayHref(key, value));
      return;
    }
    if (key === 'currency')
      document.cookie = 'usage-currency=' + value + '; Path=/; Max-Age=31536000; SameSite=Lax';
    router.push(
      href({
        [key]: value,
        usagePage: key === 'currency' ? String(page) : '1',
        ...(key === 'range' ? { bucket: '' } : {}),
        ...(key === 'provider' ? { model: '' } : {}),
      }),
      { scroll: false },
    );
  };
  const groups =
    currentView === 'providers'
      ? report.providerGroups.map((group) => ({ name: group.provider, total: group.total }))
      : report.groups.map((group) => ({ name: group.model, total: group.total }));
  const count = currentView === 'logs' ? report.logCount : groups.length;
  const pages = Math.max(1, Math.ceil(count / 20));
  const groupPage = Number(search.get('usagePage'));
  const page =
    currentView === 'logs'
      ? filters.page
      : Math.min(pages, Number.isSafeInteger(groupPage) && groupPage > 0 ? groupPage : 1);
  const success = (value: UsageTotals): string =>
    value.knownStatus ? `${((value.successful / value.knownStatus) * 100).toFixed(1)}%` : '—';
  /** 列选择只控制展示，原始计量与账单快照保持不变。 */
  const cell = (key: string, call: UsageCall): ReactNode => {
    switch (key) {
      case 'application':
        return <span title={call.agent}>{labelAgentKey(call.agent)}</span>;
      case 'provider':
        return <UsageProvider provider={call.provider} />;
      case 'model':
        return <span className={styles.model}>{call.model}</span>;
      case 'input':
        return compact(call.uncachedInputTokens);
      case 'output':
        return compact(call.outputTokens);
      case 'cacheRead':
        return (
          <span
            title={`缓存命中 ${number(call.cacheReadTokens)} · 缓存写入 ${number(call.cacheWriteTokens)}`}
          >
            {compact(call.cacheReadTokens)}
          </span>
        );
      case 'cacheWrite':
        return compact(call.cacheWriteTokens);
      case 'cacheRate':
        return call.inputTokens && call.cacheReadTokens != null
          ? `${((100 * call.cacheReadTokens) / call.inputTokens).toFixed(1)}%`
          : '—';
      case 'cost':
        return call.totalCostMicros == null ? (
          call.precision === 'unpriced' &&
          (call.inputTokens ?? 0) +
            (call.outputTokens ?? 0) +
            (call.cacheReadTokens ?? 0) +
            (call.cacheWriteTokens ?? 0) >
            0 ? (
            <ContextLink href={pricingHref(call.provider, call.model)}>未定价</ContextLink>
          ) : (
            <span title="未定价">—</span>
          )
        ) : (
          <span title={requestPriceDetail(call)}>{money(call.totalCostMicros, call.currency)}</span>
        );
      case 'speed':
        return speed(
          (call.outputTokens ?? 0) >= 100 && !call.transportError
            ? call.outputTokensPerSecond
            : null,
        );
      case 'first':
        return seconds(call.firstTokenMs);
      case 'duration':
        return seconds(call.durationMs);
      case 'status':
        return <span title={call.transportError ?? undefined}>{call.statusCode ?? '—'}</span>;
      default:
        return '—';
    }
  };
  return (
    <div className={styles.dashboard}>
      <div className={styles.filters}>
        <div className={styles.filterFields}>
          <RouteSelectField
            name="range"
            label="时间范围"
            value={filters.range}
            onValueChange={(value) => {
              select('range', value);
            }}
            options={ranges}
          />
          <RouteSelectField
            name="scope"
            label="供应商 / 模型"
            value={scopeValue}
            options={[
              { value: '', label: '供应商 / 模型' },
              ...(scopeValue && !scopeAvailable
                ? [
                    {
                      value: scopeValue,
                      label: [filters.provider, filters.model].filter(Boolean).join(' / '),
                    },
                  ]
                : []),
              ...report.providerModels.map((group) => ({
                label: group.provider || '全部供应商',
                value: JSON.stringify([group.provider]),
                children: [
                  { label: '全部模型', value: JSON.stringify([group.provider, '']) },
                  ...group.models.map((model) => ({
                    label: model,
                    value: JSON.stringify([group.provider, model]),
                  })),
                ],
              })),
            ]}
            onValueChange={(value) => {
              const [provider, model] = value ? (JSON.parse(value) as [string, string]) : ['', ''];
              router.push(href({ provider, model, usagePage: '1' }), { scroll: false });
            }}
          />
        </div>
        <div className={styles.actions}>
          <TaskAutoRefresh compact revision={revision} rolling={report.filters.range === '24h'} />
          <button
            type="button"
            className={styles.iconTrigger}
            aria-label="用量设置"
            title="用量设置"
            aria-haspopup="dialog"
            onClick={() => {
              setDrawer(true);
            }}
          >
            <Icon name="sliders" />
          </button>
        </div>
      </div>
      <div className={styles.overview}>
        <div className={styles.metricRow}>
          <div className={styles.metrics}>
            <button
              type="button"
              aria-label="成本"
              aria-pressed={metric === 'cost'}
              onClick={() => {
                setMetric('cost');
              }}
              title="按请求价格快照估算，仅合计已知金额"
            >
              <span
                title={
                  '显示币种 ' +
                  filters.currency +
                  '；1 USD = ' +
                  String(report.usdToCnyRate) +
                  ' CNY'
                }
              >
                总成本
              </span>
              <strong>
                {total.requests && total.unpriced === total.requests ? '—' : costs(total)}
              </strong>
            </button>
            <button
              type="button"
              aria-label="请求数"
              aria-pressed={metric === 'requests'}
              onClick={() => {
                setMetric('requests');
              }}
              title={
                report.legacyRuns
                  ? `${String(report.legacyRuns)} 次历史运行缺少逐请求明细`
                  : undefined
              }
            >
              <span>总请求数</span>
              <strong>{number(total.requests)}</strong>
            </button>
            <button
              type="button"
              aria-label="Tokens"
              aria-pressed={metric === 'tokens'}
              onClick={() => {
                setMetric('tokens');
              }}
              title={`新增输入 + 输出 + 缓存写入 + 缓存命中；输入已包含缓存，不重复累计${total.unknownTokens ? `，${String(total.unknownTokens)} 次请求用量不完整` : ''}`}
            >
              <span>
                真实消耗 Tokens <span className={styles.info}>?</span>
              </span>
              <strong>
                {compact(
                  total.requests && total.unknownTokens === total.requests && !total.tokens
                    ? null
                    : total.tokens,
                )}
              </strong>
            </button>
            <button
              type="button"
              aria-label="缓存命中率"
              aria-pressed={metric === 'hitRate'}
              onClick={() => {
                setMetric('hitRate');
              }}
              title="缓存命中 ÷（新增输入 + 缓存写入 + 缓存命中）"
            >
              <span>
                缓存命中率 <span className={styles.info}>?</span>
              </span>
              <strong>{rate(total)}</strong>
            </button>
          </div>
          {expanded ? (
            <div
              id="usage-extra-metrics"
              className={[styles.metrics, styles.extraMetrics].join(' ')}
            >
              <article>
                <span>新增输入</span>
                <strong>
                  {compact(
                    total.requests && total.unknownUncached === total.requests
                      ? null
                      : total.uncached,
                  )}
                </strong>
              </article>
              <article>
                <span>输出</span>
                <strong>
                  {compact(
                    total.requests && total.unknownOutput === total.requests ? null : total.output,
                  )}
                </strong>
              </article>
              <article title="供应商未上报缓存写入时不推测为零">
                <span>
                  缓存写入 <span className={styles.info}>?</span>
                </span>
                <strong>
                  {total.requests && total.unknownCacheWrite === total.requests
                    ? 'N/A'
                    : compact(total.cacheWrite)}
                </strong>
              </article>
              <article>
                <span>缓存命中</span>
                <strong>
                  {compact(
                    total.requests && total.unknownCache === total.requests
                      ? null
                      : total.cacheRead,
                  )}
                </strong>
              </article>
            </div>
          ) : null}
          <button
            type="button"
            className={styles.more}
            aria-label="更多指标"
            title={expanded ? '收起更多指标' : '展开更多指标'}
            aria-expanded={expanded}
            aria-controls="usage-extra-metrics"
            onClick={() => {
              setExpanded(!expanded);
            }}
          >
            <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={16} />
          </button>
        </div>
        <UsageChart
          report={{ buckets: report.buckets, filters, interval: report.interval }}
          chartStyle={chartStyle}
          metric={metric}
          selectedAt={filters.bucket}
          onSelect={(at) => {
            router.push(
              href({ view: 'logs', usagePage: '1', bucket: String(at) }) + '#usage-logs',
              {
                scroll: true,
              },
            );
          }}
        />
      </div>
      <section id="usage-logs" className={styles.logs} aria-label="用量明细">
        <div className={styles.logHeading}>
          <nav className={styles.tabs} aria-label="统计明细">
            {(
              [
                ['logs', '请求日志'],
                ['providers', '供应商'],
                ['models', '模型'],
              ] as const
            ).map(([key, label]) => (
              <NavigationLink
                key={key}
                href={displayHref('view', key)}
                prefetch={false}
                onNavigate={(event) => {
                  // 报告已包含三个视图的数据。仅跨页返回第一页时需要重新查询。
                  event.preventDefault();
                  if (page !== 1 || filters.page !== 1) {
                    router.push(displayHref('view', key));
                    return;
                  }
                  if (key === currentView) return;
                  window.history.pushState(null, '', displayHref('view', key));
                }}
                aria-current={currentView === key ? 'page' : undefined}
              >
                {label}
                <small className={styles.tabCount} aria-hidden="true">
                  {key === 'logs'
                    ? report.logCount
                    : key === 'providers'
                      ? report.providerGroups.length
                      : report.groups.length}
                </small>
              </NavigationLink>
            ))}
          </nav>
          {currentView === 'logs' ? (
            <div className={styles.logTools}>
              <div className={styles.statusSelect}>
                <RouteSelectField
                  name="statusCode"
                  label="状态码"
                  value={filters.statusCode}
                  onValueChange={(value) => {
                    select('statusCode', value);
                  }}
                  options={[
                    { value: '', label: '全部状态码' },
                    ...report.statusCodes.map((code) => ({
                      value: String(code),
                      label: String(code),
                    })),
                    { value: 'unknown', label: '无状态码' },
                  ]}
                />
              </div>
              <UsageChecklist label="请求日志的列">
                {columns.map(([key, label]) => (
                  <label key={key}>
                    <input
                      type="checkbox"
                      checked={visible.includes(key)}
                      onChange={(event) => {
                        select(
                          'columns',
                          (event.target.checked
                            ? [...visible, key]
                            : visible.filter((item) => item !== key)
                          ).join(','),
                        );
                      }}
                    />
                    {label}
                  </label>
                ))}
                {columns.some(
                  ([key]) => visible.includes(key) !== defaultColumns.includes(key),
                ) && (
                  <button
                    type="button"
                    onClick={() => {
                      select('columns', defaultColumns.join(','));
                    }}
                  >
                    恢复默认列
                  </button>
                )}
              </UsageChecklist>
            </div>
          ) : (
            <span className={styles.sortLabel}>按请求数排序</span>
          )}
        </div>
        {currentView === 'logs' && filters.bucket !== undefined && (
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              router.push(href({ bucket: '', usagePage: '1' }), { scroll: false });
            }}
          >
            {shanghaiLogDateTime.format(filters.bucket)} 至{' '}
            {shanghaiLogDateTime.format(filters.bucket + report.interval)} × 清除时段
          </button>
        )}
        <DataTableLoading>
          {count === 0 ? (
            <div data-table-empty className={styles.empty}>
              <h3>暂无用量记录</h3>
            </div>
          ) : (
            <div data-table-scroll className={styles.tableScroll}>
              <table>
                <caption className="sr-only">
                  {currentView === 'logs'
                    ? '请求日志'
                    : currentView === 'models'
                      ? '模型用量汇总'
                      : '供应商用量汇总'}
                </caption>
                <thead>
                  {currentView === 'logs' ? (
                    <tr>
                      <th>时间</th>
                      {columns
                        .filter(([key]) => visible.includes(key))
                        .map(([key, label]) => (
                          <th
                            key={key}
                            title={
                              key === 'speed'
                                ? '输出不少于 100 Tokens 时：输出 / 首个有效内容到响应结束的秒数'
                                : key === 'first'
                                  ? '从请求开始到首个有效流式内容'
                                  : undefined
                            }
                          >
                            {label}
                            {key === 'speed' || key === 'first' ? (
                              <>
                                {' '}
                                <span className={styles.info}>?</span>
                              </>
                            ) : null}
                          </th>
                        ))}
                    </tr>
                  ) : (
                    <tr>
                      <th>{currentView === 'models' ? '模型' : '供应商'}</th>
                      <th>请求数</th>
                      <th>Tokens</th>
                      <th>成本</th>
                      <th>缓存命中率</th>
                      <th>成功率</th>
                      <th title="有效输出总数 / 生成时间总和，仅成功流式且输出至少 100 Tokens">
                        速度 <span className={styles.info}>?</span>
                      </th>
                      <th title="成功流式请求首字时间的中位数">
                        首字 <span className={styles.info}>?</span>
                      </th>
                    </tr>
                  )}
                </thead>
                <tbody>
                  {currentView === 'logs'
                    ? report.calls.map((call) => (
                        <tr
                          key={call.id}
                          title={`${call.statusCode == null ? '无状态码' : `HTTP ${String(call.statusCode)}`}${call.transportError ? ` · ${call.transportError}` : ''}`}
                        >
                          <td title={shanghaiLogDateTime.format(call.requestedAt)}>
                            {shanghaiLogTime.format(call.requestedAt)}
                          </td>
                          {columns
                            .filter(([key]) => visible.includes(key))
                            .map(([key]) => (
                              <td key={key}>{cell(key, call)}</td>
                            ))}
                        </tr>
                      ))
                    : groups.slice((page - 1) * 20, page * 20).map((group) => (
                        <tr key={group.name}>
                          <td>
                            {currentView === 'providers' ? (
                              <UsageProvider provider={group.name} />
                            ) : (
                              group.name
                            )}
                          </td>
                          <td>{number(group.total.requests)}</td>
                          <td title={group.total.unknownTokens ? '部分请求用量未上报' : undefined}>
                            {compact(group.total.tokens)}
                          </td>
                          <td>
                            {group.total.unpriced === group.total.requests
                              ? '—'
                              : costs(group.total)}
                          </td>
                          <td>{rate(group.total)}</td>
                          <td>{success(group.total)}</td>
                          <td>{speed(group.total.outputTokensPerSecond)}</td>
                          <td>{seconds(group.total.firstTokenMs)}</td>
                        </tr>
                      ))}
                </tbody>
              </table>
            </div>
          )}
          <nav className={styles.pagination} aria-label="用量日志分页">
            <span className={styles.recordCount}>共 {count} 条记录</span>
            {page > 1 ? (
              <TableLink
                aria-label="上一页"
                href={href({ usagePage: String(page - 1) })}
                prefetch={false}
              >
                ‹
              </TableLink>
            ) : (
              <span aria-label="上一页">‹</span>
            )}
            <span>
              {page} / {pages}
            </span>
            {page < pages ? (
              <TableLink
                aria-label="下一页"
                href={href({ usagePage: String(page + 1) })}
                prefetch={false}
              >
                ›
              </TableLink>
            ) : (
              <span aria-label="下一页">›</span>
            )}
          </nav>
        </DataTableLoading>
      </section>
      <dialog
        ref={dialog}
        aria-labelledby="usage-settings-title"
        className={styles.drawer}
        onClose={() => {
          setDrawer(false);
        }}
        onClick={(e) => {
          if (
            e.target === dialog.current &&
            e.clientX < e.currentTarget.getBoundingClientRect().left
          )
            e.currentTarget.close();
        }}
      >
        <header>
          <h2 id="usage-settings-title">用量设置</h2>
          <button type="button" aria-label="关闭用量设置" onClick={() => dialog.current?.close()}>
            ×
          </button>
        </header>
        {drawer ? (
          <>
            <section className={styles.settingsSection}>
              <h3>显示</h3>
              <div className={styles.settingsCard}>
                <div className={styles.settingRow}>
                  <span>币种</span>
                  <RouteSelectField
                    name="currency"
                    label="币种"
                    value={filters.currency}
                    onValueChange={(value) => {
                      select('currency', value);
                    }}
                    options={[
                      { value: 'USD', label: 'USD · 美元' },
                      { value: 'CNY', label: 'CNY · 人民币' },
                    ]}
                  />
                </div>
                <div className={styles.settingRow}>
                  <span>趋势图样式</span>
                  <SelectField
                    name="chart"
                    label="趋势图样式"
                    value={chartStyle}
                    options={[
                      { value: 'bar', label: '柱形图' },
                      { value: 'area', label: '曲线面积图' },
                    ]}
                    onValueChange={(value) => {
                      select('chart', value);
                    }}
                  />
                </div>
                <div className={styles.settingRow}>
                  <span>今日用量摘要</span>
                  <UsageChecklist
                    label="今日用量摘要"
                    summary={
                      todayMetrics
                        .filter(([key]) => summaryItems.includes(key))
                        .map(([, label]) => label)
                        .join(' + ') || '不显示'
                    }
                  >
                    {todayMetrics.map(([key, label]) => (
                      <label key={key}>
                        <input
                          type="checkbox"
                          checked={summaryItems.includes(key)}
                          disabled={!summaryItems.includes(key) && summaryItems.length >= 2}
                          onChange={() => {
                            toggleSummary(key);
                          }}
                        />
                        {label}
                      </label>
                    ))}
                  </UsageChecklist>
                </div>
              </div>
            </section>
            <section className={styles.settingsSection}>
              <h3>定价</h3>
              <div className={styles.pricingRow}>
                <span>模型单价</span>
                <NavigationLink href="/tasks?tab=pricing" className="button-secondary">
                  管理定价
                </NavigationLink>
              </div>
            </section>
          </>
        ) : null}
      </dialog>
    </div>
  );
}
