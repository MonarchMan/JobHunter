'use client';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { usePathname, useSearchParams } from 'next/navigation.js';
import type { readOfficialSources } from '../../src/server/official-sources.js';
import { usePageSnapshot } from '../../src/client/use-page-snapshot.js';
import {
  officialSourceSearch,
  readOfficialSourceParameters,
  sourcePageRowOptions,
  sourceSearchMaxLength,
} from '../../src/shared/official-source-pagination.js';
import { pageSizes } from '../../src/shared/page-size.js';
import { EmptyStateIcon } from '../components/empty-state-icon.js';
import { MultiSelectField } from '../components/forms/multi-select-field.js';
import { NavigationLink } from '../components/layout/navigation-pending.js';
import { Pagination } from '../components/lists/pagination.js';
import { CompanySourceCard } from './company-source-card.js';
import { SourceChannelSyncAction } from './source-actions.js';
import styles from './page.module.css';

/** 更新公司和渠道时保留展开的卡片与编辑状态。 */
export function OfficialSources({
  initial,
  at,
}: {
  initial: ReturnType<typeof readOfficialSources>;
  at: number;
}): ReactElement {
  const parameters = useSearchParams();
  const navigation = new URLSearchParams();
  for (const name of ['returnTo', 'companyFocus', 'channelFocus', 'sourceFocus']) {
    const value = parameters.get(name);
    if (value) navigation.set(name, value);
  }
  const navigationSuffix = navigation.size ? `&${navigation.toString()}` : '';
  const active = usePathname() === '/sources' && parameters.get('channel') !== 'platform';
  const { keyword, industryKeys, pageSize, pageRows, legacySize, search } = useMemo(
    () => readOfficialSourceParameters(parameters),
    [parameters],
  );
  const snapshot = usePageSnapshot(
    'sources',
    search,
    '/api/sources/list?' + search,
    search === initial.search ? initial : undefined,
    at,
    active,
  );
  const data = snapshot.data ?? initial;
  const { syncReady, activeSyncChannel, companies, sourcePage, total, channelIds, industries } =
    data;
  // 保留从扩展页或历史地址带入的停用项，用户仍可通过“全部行业”清空。
  const industryOptions = industries
    .filter(({ key, enabled }) => enabled || industryKeys.includes(key))
    .map(({ key, name }) => ({ value: key, label: name }));
  const industryUnavailable =
    industryKeys.length > 0 &&
    !industries.some(({ key, enabled }) => enabled && industryKeys.includes(key));
  const loading = data.search !== search || snapshot.isPlaceholderData;
  const layoutRequest = useRef<string | null>(null);
  // 自动换算列数只调整同一批公司所占页数，仍可按稳定的来源身份操作已展示卡片。
  const adaptingLayout = loading && layoutRequest.current === search && data.keyword === keyword;
  const grid = useRef<HTMLDivElement>(null);
  const [layoutColumns, setLayoutColumns] = useState(0);
  const [draft, setDraft] = useState(keyword);
  const searchInput = useRef<HTMLInputElement>(null);
  const previousKeyword = useRef(keyword);
  const [composing, setComposing] = useState(false);
  const requestedKeyword = useRef<string | null>(null);
  const nextKeyword = draft.trim();
  const hasCompanies = companies.length > 0;
  const { current } = sourcePage;
  const pageColumns = pageSize / pageRows;
  const sizeOptions: readonly number[] = legacySize
    ? pageSizes
    : sourcePageRowOptions.map((rows) => rows * pageColumns);

  useEffect(() => {
    // 首屏脚本加载期间输入框已经可以键入，接管时保留浏览器里实际输入的内容。
    if (previousKeyword.current === keyword) {
      setDraft(searchInput.current?.value ?? keyword);
      return;
    }
    previousKeyword.current = keyword;
    // 本次搜索提交时可能已有新的输入；历史导航则以目标 URL 恢复输入框。
    if (requestedKeyword.current === keyword) requestedKeyword.current = null;
    else setDraft(keyword);
  }, [keyword]);

  /** 行业立即生效，搜索防抖结束后沿用最新行业；两者都从当前网格的第一页开始。 */
  const applyFilters = useCallback(
    (term: string, keys: readonly string[]) => {
      requestedKeyword.current = term === keyword ? null : term;
      layoutRequest.current = null;
      const size = layoutColumns ? layoutColumns * pageRows : pageSize;
      const rows = layoutColumns || !legacySize ? pageRows : undefined;
      window.history.replaceState(
        null,
        '',
        `/sources?${officialSourceSearch(1, size, rows, term, keys)}${navigationSuffix}`,
      );
    },
    [keyword, layoutColumns, pageRows, pageSize, legacySize, navigationSuffix],
  );

  useEffect(() => {
    if (!active || composing || nextKeyword === keyword) return;
    const timer = setTimeout(() => {
      applyFilters(nextKeyword, industryKeys);
    }, 200);
    return () => {
      clearTimeout(timer);
    };
  }, [active, composing, keyword, nextKeyword, industryKeys, applyFilters]);

  useEffect(() => {
    const element = grid.current;
    if (!element) return;
    // auto-fill 保留末页的空轨道；读取实际轨道也能反映侧栏和浏览器缩放带来的布局变化。
    const measure = (): void => {
      const tracks = getComputedStyle(element).gridTemplateColumns;
      if (tracks !== 'none') setLayoutColumns(tracks.trim().split(/\s+/).length);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [hasCompanies]);

  useEffect(() => {
    const size = layoutColumns * pageRows;
    if (
      !active ||
      !hasCompanies ||
      !size ||
      size === pageSize ||
      loading ||
      nextKeyword !== keyword
    )
      return;
    // 自动适配时保留当前页的首项所在位置，且不增加一条浏览器历史。
    const page = Math.floor(((current - 1) * pageSize) / size) + 1;
    const nextSearch = officialSourceSearch(page, size, pageRows, keyword, industryKeys);
    layoutRequest.current = nextSearch;
    window.history.replaceState(null, '', `/sources?${nextSearch}${navigationSuffix}`);
  }, [
    active,
    current,
    hasCompanies,
    layoutColumns,
    pageRows,
    pageSize,
    keyword,
    industryKeys,
    nextKeyword,
    navigationSuffix,
    loading,
  ]);

  useEffect(() => {
    if (!loading && layoutRequest.current === search) layoutRequest.current = null;
  }, [loading, search]);

  return (
    <div className={styles.panel}>
      <div className={styles.actions} data-official-source-actions>
        <MultiSelectField
          name="industry"
          label="行业"
          allLabel="全部"
          options={industryOptions}
          value={industryKeys}
          onValueChange={(keys) => {
            applyFilters(composing ? keyword : nextKeyword, keys);
          }}
        />
        <input
          ref={searchInput}
          type="search"
          aria-label="搜索公司"
          placeholder="搜索公司"
          className={styles.search}
          maxLength={sourceSearchMaxLength}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
          onCompositionStart={() => {
            setComposing(true);
          }}
          onCompositionEnd={(event) => {
            setDraft(event.currentTarget.value);
            setComposing(false);
          }}
        />
        {total > 0 ? (
          <div className={styles.syncAll}>
            <SourceChannelSyncAction
              // 输入防抖和切换筛选期间仍显示上一批卡片，禁止提交旧渠道。
              channelIds={
                loading || composing || nextKeyword !== keyword || snapshot.isError
                  ? []
                  : channelIds
              }
              contextLabel={keyword || industryKeys.length ? '筛选结果' : '全部官网来源'}
              actionLabel="全部同步"
              syncReady={syncReady}
            />
          </div>
        ) : null}
      </div>
      {!syncReady ? (
        <section
          id="source-sync-prerequisite"
          className={styles.prerequisite}
          aria-labelledby="source-sync-prerequisite-title"
        >
          <div>
            <h2 id="source-sync-prerequisite-title">确认目标岗位后再同步</h2>
            <p>请先在个人资料中填写并保存目标岗位，系统确认职位大类后才会开始同步。</p>
          </div>
          <NavigationLink className="button-primary" href="/my?tab=profile#resume-intention">
            去确认目标岗位
          </NavigationLink>
        </section>
      ) : null}
      {snapshot.isError ? (
        <div role="alert" className={styles.actions}>
          <span>读取招聘来源失败。</span>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              void snapshot.refetch();
            }}
          >
            重试
          </button>
        </div>
      ) : null}
      <div
        aria-busy={loading && !snapshot.isError && !adaptingLayout}
        inert={loading && !adaptingLayout}
      >
        {!hasCompanies && (data.keyword || industryKeys.length > 0) ? (
          <section
            className="empty-state page-empty-state"
            aria-labelledby="sources-search-empty-title"
          >
            <EmptyStateIcon name="search" />
            <h2 id="sources-search-empty-title">
              {industryUnavailable ? '所选行业扩展已停用或不可用' : '没有匹配的公司'}
            </h2>
            {industryUnavailable ? (
              <NavigationLink className="button-primary" href="/extensions">
                管理扩展
              </NavigationLink>
            ) : null}
          </section>
        ) : !hasCompanies ? (
          <section className="empty-state page-empty-state" aria-labelledby="sources-empty-title">
            <EmptyStateIcon name="sources" />
            <h2 id="sources-empty-title">还没有招聘来源</h2>
            <p>先用 CLI 初始化或导入招聘来源，回来后就能在这里管理同步和健康检查。</p>
            <NavigationLink className="button-primary" href="/">
              返回工作台
            </NavigationLink>
          </section>
        ) : (
          <>
            <div className={styles.list} data-source-list ref={grid}>
              {companies.map(([companyId, channels]) => (
                <CompanySourceCard
                  key={companyId}
                  channels={channels}
                  settings={data.settings}
                  syncReady={syncReady}
                  activeSyncChannel={activeSyncChannel}
                  initialChannel={
                    parameters.get('companyFocus') === companyId
                      ? parameters.get('channelFocus')
                      : null
                  }
                  initialSourceId={
                    parameters.get('companyFocus') === companyId
                      ? (parameters.get('sourceFocus') ?? undefined)
                      : undefined
                  }
                />
              ))}
            </div>
            <div inert={adaptingLayout} aria-busy={adaptingLayout}>
              <Pagination
                local
                total={sourcePage.total}
                pageSize={pageSize}
                pageSizeOptions={sizeOptions}
                currentPage={current}
                totalPages={sourcePage.totalPages}
                label="招聘来源分页"
                createHref={(page) =>
                  `/sources?${officialSourceSearch(page, pageSize, legacySize ? undefined : pageRows, keyword, industryKeys)}${navigationSuffix}`
                }
                createPageSizeHref={(size) =>
                  `/sources?${officialSourceSearch(1, size, sourcePageRowOptions[sizeOptions.indexOf(size)], keyword, industryKeys)}${navigationSuffix}`
                }
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
