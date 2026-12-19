import { TaskRefreshScope } from './task-auto-refresh.js';
import { TaskTabs } from './task-tabs.js';
import { UsagePricing } from './usage-pricing.js';
import { UsagePanel } from './usage-panel.js';
import { listPageSize } from '../../src/server/job-query.js';
import type { Metadata } from 'next';
import { Suspense, type ReactElement } from 'react';
import { cookies } from 'next/headers.js';
import { readTodayItems, type TodayMetric } from './usage-display.js';
import { readUsagePage, type UsageSnapshot } from '../../src/server/usage-page.js';
import { TodayMetrics } from './today-summary.js';
import { NavigationPanel } from '../components/layout/navigation-panel.js';
import { taskStatusLabels } from '../components/status-labels.js';
import {
  isTaskGroup,
  taskGroupLabels,
  taskIdentity,
  taskSearchMaxLength,
} from '@jobhunter/recruitment/contracts/presentation';
import { getWebContainer } from '../../src/server/container.js';
import { getWebQueries } from '../../src/server/web-queries.js';
import { browserTestRenderDelay } from '../../src/server/browser-test-render-delay.js';
import { firstSearchParameter, type SearchParameterSource } from '../../src/server/job-query.js';
import { TableRequestScope } from '../components/lists/table-request.js';
import { SelectField } from '../components/forms/select-field.js';
import { MultiSelectField } from '../components/forms/multi-select-field.js';
import { readDiagnostics } from '../../src/server/task-list-page.js';
import { DiagnosticTables } from './diagnostic-tables.js';
import { ContextReturnLink } from '../components/layout/context-navigation.js';
import styles from './page.module.css';

export const dynamic = 'force-dynamic';
// 仅复用同一地址的短期导航结果，任务列表和用量仍按各自的刷新机制读取。
export const unstable_dynamicStaleTime = 5;
export const metadata: Metadata = { title: '任务与 Agent 运行' };

interface TasksPageProperties {
  readonly searchParams: Promise<SearchParameterSource>;
}

/** 页签在任务或用量数据查询之前确定；同一路由切换视图时重置数据边界。 */
export default async function TasksPage({
  searchParams,
}: TasksPageProperties): Promise<ReactElement> {
  const parameters = await searchParams;
  const tab = firstSearchParameter(parameters, 'tab');
  const view = tab === 'usage' || tab === 'pricing' ? tab : 'tasks';
  const saved = await cookies();
  const requestedCurrency =
    (view === 'usage' ? firstSearchParameter(parameters, 'currency') : undefined) ??
    saved.get('usage-currency')?.value;
  const currency = requestedCurrency === 'CNY' ? 'CNY' : 'USD';
  const todayItems = readTodayItems(saved.get('usage-today')?.value);
  const report = view === 'usage' ? readUsagePage(parameters, currency) : null;
  return (
    <main id="main-content" tabIndex={-1}>
      <ContextReturnLink />
      <TaskRefreshScope key={view}>
        <TaskTabs
          view={view}
          summary={
            todayItems.length > 0 ? (
              <Suspense fallback={null}>
                <TodaySummary report={report} currency={currency} items={todayItems} />
              </Suspense>
            ) : null
          }
        />
        <NavigationPanel
          viewKey={view}
          loadingLabel={
            {
              usage: '正在加载用量统计',
              pricing: '正在加载模型定价',
              tasks: '正在加载任务与 Agent',
            }[view]
          }
        >
          <TableRequestScope>
            {view === 'pricing' ? (
              <UsagePricing />
            ) : report ? (
              <UsageContent result={report} todayItems={todayItems} />
            ) : (
              <TasksContent parameters={parameters} />
            )}
          </TableRequestScope>
        </NavigationPanel>
      </TaskRefreshScope>
    </main>
  );
}

type TaskContentProperties = Readonly<{ parameters: SearchParameterSource }>;

/** 从同一次请求账本快照生成今日摘要，忽略图表的时段及供应商选择。 */
async function TodaySummary({
  report,
  currency,
  items,
}: {
  report: Promise<UsageSnapshot> | null;
  currency: 'USD' | 'CNY';
  items: TodayMetric[];
}): Promise<ReactElement | null> {
  const data = await report;
  return (
    <TodayMetrics
      initial={data?.todayTotal ?? (await getWebQueries()).usage.today(currency)}
      search={data?.search ?? null}
      at={data?.at ?? Date.now()}
      currency={currency}
      items={items}
    />
  );
}
/** 用量报告和页签摘要分别流式呈现，共用一次查询。 */
async function UsageContent({
  result,
  todayItems,
}: {
  result: Promise<UsageSnapshot>;
  todayItems: TodayMetric[];
}): Promise<ReactElement> {
  await browserTestRenderDelay('usage');
  return <UsagePanel initial={await result} todayItems={todayItems} />;
}

/** 读取任务与 Agent 列表，明细仍由原有入口按需查询。 */
async function TasksContent({ parameters }: TaskContentProperties): Promise<ReactElement> {
  const requestedCurrency = firstSearchParameter(parameters, 'currency');
  const displayCurrency: 'USD' | 'CNY' = requestedCurrency === 'CNY' ? 'CNY' : 'USD';
  const container = await getWebContainer();
  const revision = container.services.activity().revision;
  const sizes = {
    taskPageSize: String(listPageSize(parameters, 'taskPageSize')),
    agentPageSize: String(listPageSize(parameters, 'agentPageSize')),
  };
  const { diagnostics, range, statuses, taskType, taskQuery, taskOrder } = readDiagnostics(
    container.services,
    {
      ...parameters,
      ...sizes,
    },
  );
  // 同名多选参数规范化后供分页、排序、币种切换及后台重读共同使用。
  const queryParameters: SearchParameterSource = {
    ...parameters,
    status: statuses.join(',') || undefined,
  };
  const currencyHrefs = (['USD', 'CNY'] as const).reduce(
    (result, currency) => {
      const query = new URLSearchParams();
      for (const [key, raw] of Object.entries(queryParameters)) {
        const value = typeof raw === 'string' || raw === undefined ? raw : raw[0];
        if (value && key !== 'currency') query.set(key, value);
      }
      query.set('currency', currency);
      result[currency] = `/tasks?${query.toString()}`;
      return result;
    },
    {} as Record<'USD' | 'CNY', string>,
  );
  const search = new URLSearchParams({ ...sizes, range });
  for (const name of ['taskPage', 'agentPage', 'type', 'status']) {
    const value = firstSearchParameter(queryParameters, name);
    if (value) search.set(name, value);
  }
  if (taskQuery) search.set('q', taskQuery);
  if (taskOrder) {
    search.set('taskSort', taskOrder.field);
    search.set('taskDirection', taskOrder.direction);
  }
  const fields = (
    <>
      {['taskPageSize', 'agentPageSize', 'agentPage', 'currency', 'returnTo'].map((name) => {
        const value = firstSearchParameter(parameters, name);
        return value ? <input key={name} type="hidden" name={name} value={value} /> : null;
      })}
      {taskOrder ? (
        <>
          <input type="hidden" name="taskSort" value={taskOrder.field} />
          <input type="hidden" name="taskDirection" value={taskOrder.direction} />
        </>
      ) : null}
      <label>
        时间
        <SelectField
          name="range"
          label="时间"
          defaultValue={range}
          options={[
            { value: 'today', label: '当天' },
            { value: '7d', label: '近7天' },
            { value: '30d', label: '近30天' },
            { value: 'all', label: '全部' },
          ]}
        />
      </label>
      <div className={styles.filterField}>
        <span>状态</span>
        <MultiSelectField
          name="status"
          label="状态"
          defaultValue={statuses}
          options={[
            { value: 'pending', label: '等待中' },
            { value: 'running', label: taskStatusLabels.running },
            { value: 'failed', label: '失败' },
            { value: 'warning', label: '警告' },
            { value: 'succeeded', label: '已完成' },
            { value: 'cancelled', label: '已取消' },
          ]}
        />
      </div>
      <label>
        类型
        <SelectField
          name="type"
          label="类型"
          defaultValue={taskType ?? ''}
          options={[
            { value: '', label: '全部' },
            ...Object.entries(taskGroupLabels).map(([value, label]) => ({ value, label })),
            ...(taskType && !isTaskGroup(taskType)
              ? [{ value: taskType, label: taskIdentity(taskType).name }]
              : []),
          ]}
        />
      </label>
      <input
        className={styles.taskSearch}
        name="q"
        type="search"
        aria-label="搜索任务"
        placeholder="搜索任务"
        maxLength={taskSearchMaxLength}
        defaultValue={taskQuery}
      />
    </>
  );
  return (
    <DiagnosticTables
      initial={diagnostics}
      at={Date.now()}
      fieldsKey={JSON.stringify([range, statuses, taskType, taskQuery])}
      fields={fields}
      search={search.toString()}
      parameters={queryParameters}
      taskOrder={taskOrder}
      revision={revision}
      displayCurrency={displayCurrency}
      currencyHrefs={currencyHrefs}
      rate={Number(process.env.MODEL_USD_TO_CNY_RATE ?? '7.2')}
    />
  );
}
