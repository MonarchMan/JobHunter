'use client';

import type {
  WebSource,
  WebSourceChannel,
  WebSourceSettings,
} from '@jobhunter/recruitment/contracts/web';
import { memo, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Icon } from '../components/ui-icon.js';
import { SourceJobCounts } from './source-job-counts.js';
import { SourceSettingsDrawer } from './source-settings-drawer.js';
import tipStyles from '../components/button-tooltip.module.css';
import { scheduleLabel } from './schedule-label.js';
import { channelLabels, healthLabels, sourceName } from './source-name.js';
import { CompanyLogo } from '../components/company-logo.js';
import { ContextLink } from '../components/layout/context-navigation.js';
import { officialJobsHref, taskDetailHref } from '../../src/shared/context-navigation.js';
import { SelectField } from '../components/forms/select-field.js';
import { tableRowClick } from '../components/lists/table-row-activation.js';
import { labelStatus, supportStatusLabels } from '../components/status-labels.js';
import { hasSyncRunIssue } from '../tasks/task-presentation.js';
import { SourceChannelSyncAction } from './source-actions.js';
import styles from './company-source-card.module.css';

const successDate = new Intl.DateTimeFormat('zh-CN');
const scheduleDate = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

function classNames(...names: readonly (string | false | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}

type RecruitmentChannel = WebSourceChannel['channel'];
type SelectedChannel = 'all' | RecruitmentChannel;

const healthWeight: Record<WebSource['healthStatus'], number> = {
  healthy: 0,
  unknown: 1,
  degraded: 2,
  unhealthy: 3,
};

/** 按最差成员状态聚合当前视图的运行健康，空渠道保持未知。 */
function aggregateHealth(sources: readonly WebSource[]): WebSource['healthStatus'] {
  if (sources.length === 0) return 'unknown';
  return sources.reduce<WebSource['healthStatus']>(
    (worst, source) =>
      healthWeight[source.healthStatus] > healthWeight[worst] ? source.healthStatus : worst,
    'healthy',
  );
}

/** 公司总览和物理来源共用跳转入口，详情按钮仅在具体来源卡片上显示。 */
function SourceLinks({
  jobsHref,
  latestRun,
  originParams = {},
  children,
}: Readonly<{
  jobsHref: string;
  latestRun: WebSource['latestRun'];
  originParams?: Record<string, string>;
  children?: React.ReactNode;
}>): ReactElement {
  const failed = latestRun?.status === 'failed';
  const warning =
    latestRun !== null && latestRun.status !== 'cancelled' && !failed && hasSyncRunIssue(latestRun);
  return (
    <div className={styles.sourceLinks} data-source-links>
      {children}
      <ContextLink href={jobsHref} originParams={originParams}>
        职位
      </ContextLink>
      {latestRun ? (
        <ContextLink
          href={taskDetailHref(latestRun.id)}
          originParams={originParams}
          className={classNames(failed && styles.failedTask, warning && styles.warningTask)}
          aria-description={failed ? '最近同步失败' : warning ? '最近同步有警告' : '最近同步任务'}
        >
          任务
        </ContextLink>
      ) : null}
    </div>
  );
}

/** 卡片和弹窗均只读，弹窗补充职位存量及运行状态。 */
function SourcePanel({
  source,
  channel,
  channelSchedule,
  detailed = false,
}: Readonly<{
  source: WebSource;
  channel: RecruitmentChannel;
  channelSchedule: WebSource['schedule'];
  detailed?: boolean;
}>): ReactElement {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const label = channelLabels[channel];
  const originParams = {
    companyFocus: source.companyId,
    channelFocus: channel,
    sourceFocus: source.id,
  };
  const officialLink = (
    <a
      className={styles['source-official-link']}
      href={source.officialUrl}
      title={source.officialUrl}
      target="_blank"
      rel="noopener noreferrer"
    >
      {sourceName(source, channel)}
      {detailed ? <Icon name="external" size={14} /> : null}
    </a>
  );
  return (
    <section
      className={classNames(styles['company-source-view'], styles['company-source-panel'])}
      data-company-source-panel={detailed ? undefined : ''}
      aria-label={`${source.companyName} ${label}来源`}
    >
      <header
        className={classNames(
          styles['company-source-panel-header'],
          detailed && styles.detailHeading,
        )}
      >
        <div>{detailed ? <h2>{officialLink}</h2> : officialLink}</div>
        <div className={styles['source-badges']}>
          <span className={classNames('status', styles[`health-${source.healthStatus}`])}>
            {healthLabels[source.healthStatus]}
          </span>
          <span className={classNames('status', styles[`support-${source.supportStatus}`])}>
            {labelStatus(supportStatusLabels, source.supportStatus)}
          </span>
        </div>
      </header>
      {detailed ? <SourceJobCounts source={source} /> : null}
      <dl className={classNames('facts', styles['source-facts'])} data-source-facts>
        <div>
          <dt>同步计划</dt>
          <dd>{channelSchedule ? scheduleLabel(channelSchedule.cronExpression) : '无'}</dd>
        </div>
        {detailed ? (
          <div>
            <dt>下次执行</dt>
            <dd>
              {source.schedule?.enabled
                ? scheduleDate.format(new Date(source.schedule.nextRunAt))
                : '—'}
            </dd>
          </div>
        ) : null}
        <div>
          <dt>最近成功</dt>
          <dd>
            {source.lastSuccessAt ? scheduleDate.format(new Date(source.lastSuccessAt)) : '—'}
          </dd>
        </div>
        {detailed ? (
          <div>
            <dt>连续失败</dt>
            <dd>{source.consecutiveFailures}</dd>
          </div>
        ) : null}
      </dl>
      <SourceLinks
        jobsHref={officialJobsHref(source.companyName, channel, source.slug)}
        latestRun={source.latestRun}
        originParams={originParams}
      >
        {!detailed ? (
          <button
            ref={trigger}
            type="button"
            data-source-details
            aria-haspopup="dialog"
            onClick={() => {
              setOpen(true);
            }}
          >
            详情
          </button>
        ) : null}
      </SourceLinks>
      {open ? (
        <SourceDetails
          onClose={() => {
            setOpen(false);
            trigger.current?.focus();
          }}
        >
          <SourcePanel
            source={source}
            channel={channel}
            channelSchedule={channelSchedule}
            detailed
          />
        </SourceDetails>
      ) : null}
    </section>
  );
}

/** 只读详情支持 Escape、关闭按钮及背景点击退出。 */
function SourceDetails({
  children,
  onClose,
}: Readonly<{ children: React.ReactNode; onClose: () => void }>): ReactElement {
  const reference = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    reference.current?.showModal();
  }, []);
  // 先解除模态焦点限制，再让父级恢复触发按钮焦点并卸载详情。
  const close = (): void => {
    reference.current?.close();
    onClose();
  };
  return (
    <dialog
      ref={reference}
      className={styles.sourceDialog}
      aria-label="官网来源详情"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <button
        className={classNames('button-close', styles.dialogClose)}
        type="button"
        aria-label="关闭详情"
        onClick={close}
      >
        <Icon name="close" />
      </button>
      {children}
    </dialog>
  );
}

/** 与渠道设置共享物理来源选择，刷新后按稳定标识重新定位。 */
function SourceSwitcher({
  sources,
  channel,
  selectedId,
  onSelect,
}: Readonly<{
  sources: readonly WebSource[];
  channel: RecruitmentChannel;
  selectedId: string | undefined;
  onSelect: (id: string) => void;
}>): ReactElement | null {
  const index = Math.max(
    0,
    sources.findIndex((source) => source.id === selectedId),
  );
  const source = sources[index];
  if (!source) return null;
  const previous = sources[index - 1];
  const next = sources[index + 1];
  return (
    <div
      className={classNames(styles.sourceSwitcher, sources.length > 1 && styles.multipleSources)}
    >
      {previous ? (
        <button
          type="button"
          className={classNames(styles.sourceArrow, styles.previousSource)}
          aria-label="上一个物理来源"
          onClick={() => {
            onSelect(previous.id);
          }}
        >
          <svg
            width="14"
            height="32"
            viewBox="0 0 14 32"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M10 3 3 16 10 29" />
          </svg>
        </button>
      ) : null}
      {/* 共享周期取自有效成员。未启用的补充入口也展示渠道计划，自身下次执行仍为空。 */}
      <SourcePanel
        key={source.id}
        source={source}
        channel={channel}
        channelSchedule={sources.find((member) => member.schedule?.enabled)?.schedule ?? null}
      />
      {sources.length > 1 ? (
        <span className="sr-only" role="status">
          物理来源 {index + 1} / {sources.length}
        </span>
      ) : null}
      {next ? (
        <button
          type="button"
          className={classNames(styles.sourceArrow, styles.nextSource)}
          aria-label="下一个物理来源"
          onClick={() => {
            onSelect(next.id);
          }}
        >
          <svg
            width="14"
            height="32"
            viewBox="0 0 14 32"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m4 3 7 13-7 13" />
          </svg>
        </button>
      ) : null}
    </div>
  );
}

function CompanyOverview({
  companyName,
  sources,
  channels,
}: Readonly<{
  companyName: string;
  sources: readonly WebSource[];
  channels: readonly WebSourceChannel[];
}>): ReactElement {
  const enabledCount = sources.filter((source) => source.effectiveEnabled).length;
  const healthyCount = sources.filter((source) => source.healthStatus === 'healthy').length;
  const latestSuccessAt = sources
    .flatMap((source) => (source.lastSuccessAt ? [source.lastSuccessAt] : []))
    .sort((left, right) => Date.parse(right) - Date.parse(left))[0];

  return (
    <section
      className={classNames(styles['company-source-view'], styles['company-source-overview'])}
      aria-label={`${companyName}全部渠道总览`}
    >
      <dl className={styles['company-overview-metrics']}>
        <div>
          <dt>接入渠道</dt>
          <dd>{channels.length}</dd>
        </div>
        <div>
          <dt>当前同步来源</dt>
          <dd>
            {enabledCount} / {sources.length}
          </dd>
        </div>
        <div>
          <dt>健康来源</dt>
          <dd>
            {healthyCount} / {sources.length}
          </dd>
        </div>
        <div>
          <dt>最近成功</dt>
          <dd>{latestSuccessAt ? successDate.format(new Date(latestSuccessAt)) : '暂无'}</dd>
        </div>
      </dl>
    </section>
  );
}

/** 局部刷新保留未变渠道的引用，其他公司的进度变化无需重建本卡片。 */
export const CompanySourceCard = memo(function CompanySourceCard({
  channels,
  settings,
  syncReady,
  activeSyncChannel,
  initialChannel,
  initialSourceId,
}: Readonly<{
  channels: readonly WebSourceChannel[];
  settings: WebSourceSettings;
  syncReady: boolean;
  activeSyncChannel: RecruitmentChannel;
  initialChannel?: string | null;
  initialSourceId?: string | undefined;
}>): ReactElement {
  const initial = channels.find((channel) => channel.channel === initialChannel)?.channel ?? 'all';
  const [selected, setSelected] = useState<SelectedChannel>(initial);
  const [sourceId, setSourceId] = useState(initialSourceId);
  const [editing, setEditing] = useState(false);
  const settingsButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (initialChannel) {
      setSelected(initial);
      setSourceId(initialSourceId);
    }
  }, [initial, initialChannel, initialSourceId]);
  const sources = useMemo(() => channels.flatMap((channel) => channel.sources), [channels]);
  const selectedChannel =
    selected === 'all' ? null : (channels.find((channel) => channel.channel === selected) ?? null);
  const links = selectedChannel?.links;
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!links?.length) return;
    let timer: ReturnType<typeof setTimeout>;
    // 即使卡片保持打开或标签页从后台恢复，也按实际时刻撤下到期入口。
    const refresh = (): void => {
      clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      const next = Math.min(
        ...links.map((link) => Date.parse(link.expiresAt)).filter((end) => end > current),
      );
      if (Number.isFinite(next))
        timer = setTimeout(refresh, Math.min(next - current, 2_147_483_647));
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [links]);
  const visibleLinks = links?.filter((link) => Date.parse(link.expiresAt) > now) ?? [];
  const visibleSources = selectedChannel ? selectedChannel.sources : sources;
  const visibleChannels = selectedChannel ? [selectedChannel] : channels;
  const companyName = channels[0]?.companyName ?? '未知公司';
  const showsOverview = selected === 'all';
  const latestRun = visibleSources
    .flatMap((source) => (source.latestRun ? [source.latestRun] : []))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  const officialUrl =
    visibleSources.find((source) => source.supportStatus !== 'blocked')?.officialUrl ??
    sources.find((source) => source.supportStatus !== 'blocked')?.officialUrl;
  const companyHealth = aggregateHealth(sources);
  const activeChannelHealth = aggregateHealth(
    channels.find((channel) => channel.channel === activeSyncChannel)?.sources ?? [],
  );
  const syncContextLabel =
    selected === 'all'
      ? `${companyName}全部渠道`
      : selectedChannel
        ? `${companyName}${channelLabels[selectedChannel.channel]}`
        : companyName;

  return (
    <article
      className={styles['company-source-card']}
      data-company-source-card
      data-health-status={companyHealth}
      onClick={(event) => {
        // 与列表行共用激活规则，保留选字、下拉框、切换箭头及弹窗内的独立操作。
        if (!tableRowClick(event)) return;
        event.currentTarget.querySelector<HTMLButtonElement>('[data-source-details]')?.click();
      }}
    >
      <header className={styles['company-source-header']} data-company-source-header>
        <div className={styles['company-source-heading-block']}>
          <div className={styles['company-name-row']} data-company-name-row>
            <CompanyLogo name={companyName} variant="source-heading" />
            {officialUrl ? (
              <a
                className={styles['company-source-name-link']}
                href={officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`打开${companyName}招聘官网`}
              >
                <h2>{companyName}</h2>
              </a>
            ) : (
              <h2>{companyName}</h2>
            )}
          </div>
        </div>
        <div
          className={classNames(
            styles['company-sync-channel'],
            styles[`health-${activeChannelHealth}`],
          )}
          data-company-channel-health={activeChannelHealth}
          data-company-active-channel={activeSyncChannel}
        >
          <span className="sr-only">当前同步招聘渠道状态：</span>
          <strong>{healthLabels[activeChannelHealth]}</strong>
        </div>
        <div className={styles['company-source-controls']} data-company-source-controls>
          <label className={styles['company-channel-selector']} data-company-channel-selector>
            <SelectField
              compact
              name={`source-channel-${channels[0]?.id ?? companyName}`}
              label={`${companyName}招聘渠道`}
              value={selected}
              onValueChange={(value) => {
                // 1、只接受当前卡片提供的渠道，切换时继续复用统计与同步操作。
                if (value === 'all' || channels.some((channel) => channel.channel === value)) {
                  setSelected(value as SelectedChannel);
                  setSourceId(undefined);
                }
              }}
              options={[
                { value: 'all', label: '全部' },
                ...channels.map((channel) => ({
                  value: channel.channel,
                  label: channelLabels[channel.channel],
                })),
              ]}
            />
          </label>
          <div
            className={styles['company-source-header-actions']}
            data-company-source-header-actions
          >
            <button
              ref={settingsButton}
              type="button"
              className={classNames('button-secondary', styles.settingsButton)}
              aria-label={`${companyName}渠道设置`}
              aria-haspopup="dialog"
              onClick={() => {
                setEditing(true);
              }}
            >
              <Icon name="settings" size={20} />
              <span className={tipStyles.tooltip} role="tooltip">
                渠道设置
              </span>
            </button>
            <SourceChannelSyncAction
              channelIds={visibleChannels
                .filter(
                  (channel) =>
                    channel.effectiveEnabled &&
                    channel.sources.some((source) => source.effectiveEnabled),
                )
                .map((channel) => channel.id)}
              contextLabel={syncContextLabel}
              syncReady={syncReady}
            />
          </div>
        </div>
      </header>
      <div className={styles['company-source-panels']} data-company-source-panels>
        {visibleLinks.map((link) => (
          <a
            key={link.url + link.label}
            className={styles['source-official-link']}
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>{link.label}</span>
            <Icon name="external" size={14} />
          </a>
        ))}
        {showsOverview ? (
          <>
            <CompanyOverview companyName={companyName} sources={sources} channels={channels} />
            <SourceLinks
              jobsHref={officialJobsHref(companyName, 'all')}
              latestRun={latestRun ?? null}
            />
          </>
        ) : selectedChannel &&
          visibleSources.every((source) => source.supportStatus === 'blocked') ? (
          visibleLinks.length ? null : (
            <section className={styles['company-source-view']}>
              <p className={styles['source-channel-kicker']}>
                {channelLabels[selectedChannel.channel]}渠道
              </p>
              <h3>暂无可执行的官网来源</h3>
              <p className="muted">
                {selectedChannel.supportNote ?? '该渠道当前处于 blocked 状态。'}
              </p>
            </section>
          )
        ) : (
          <SourceSwitcher
            key={selected}
            sources={visibleSources}
            channel={selectedChannel?.channel ?? 'campus'}
            selectedId={sourceId}
            onSelect={setSourceId}
          />
        )}
      </div>
      {editing && (
        <SourceSettingsDrawer
          channels={channels}
          settings={settings}
          activeSyncChannel={activeSyncChannel}
          syncReady={syncReady}
          initialChannel={selectedChannel?.channel ?? activeSyncChannel}
          initialSourceId={sourceId}
          onClose={() => {
            setEditing(false);
            settingsButton.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </article>
  );
});
