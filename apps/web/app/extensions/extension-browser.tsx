'use client';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useRouter } from 'next/navigation.js';
import type { ExtensionItem } from '@jobhunter/recruitment/extensions';
import type { extensionStatesSchema } from '@jobhunter/recruitment/contracts/extensions';
import { mutationHeaders } from '../../src/client/csrf.js';
import { Icon } from '../components/ui-icon.js';
import { PluginMediaImage } from '../components/plugin-media.js';
import { NavigationLink } from '../components/layout/navigation-pending.js';
import styles from './extensions.module.css';

/** 列表与详情共用同一图标；Logo 加载失败时退回通用图形。 */
function ExtensionIcon({ item }: { readonly item: ExtensionItem }): ReactElement {
  const [failed, setFailed] = useState(false);
  const icon = item.presentation.icon;
  return (
    <span className={styles.icon} aria-hidden="true">
      {icon && !failed ? (
        <PluginMediaImage
          src={icon.asset}
          alt=""
          onError={() => {
            setFailed(true);
          }}
        />
      ) : (
        <Icon name="extension" size={24} />
      )}
    </span>
  );
}

/** 列表显示分类，详情同时显示内置来源和插件清单中的发布版本。 */
function ExtensionTags({
  kind,
  version,
}: {
  kind: ExtensionItem['kind'];
  version?: string;
}): ReactElement {
  return (
    <span className={styles.tags}>
      {version && <small className={styles.version}>v{version}</small>}
      {version && <small>内置</small>}
      <small data-kind={kind}>{kind === 'platform' ? '招聘平台' : '行业'}</small>
    </span>
  );
}

/** 从平台与行业插件的同一份清单派生详情、属性和操作入口。 */
function Details({ item }: { readonly item: ExtensionItem }): ReactElement {
  const platform = item.kind === 'platform';
  const provider = platform ? encodeURIComponent(item.id.slice('platform.'.length)) : '';
  return (
    <>
      <div className={styles.heading}>
        <ExtensionIcon key={item.id} item={item} />
        <div>
          <h2 id="extension-name">{item.name}</h2>
          <ExtensionTags kind={item.kind} version={item.version} />
        </div>
      </div>
      <dl className={styles.facts}>
        <div>
          <dt>提供能力</dt>
          <dd>{platform ? '关键词搜索、职位详情入库' : '官网职位同步、按公司和渠道浏览来源'}</dd>
        </div>
        <div>
          <dt>{platform ? '获取方式' : '收录公司'}</dt>
          <dd>{item.values.join('、') || '—'}</dd>
        </div>
        <div>
          <dt>使用位置</dt>
          <dd className={styles.links}>
            <NavigationLink
              href={platform ? `/sources?channel=platform&provider=${provider}` : '/sources'}
            >
              来源 › {platform ? '招聘平台' : '公司官网'}
            </NavigationLink>
            <NavigationLink
              href={
                platform ? `/jobs?source=platform&provider=${provider}` : '/jobs?source=official'
              }
            >
              职位 › {platform ? '平台职位' : '官网职位'}
            </NavigationLink>
          </dd>
        </div>
      </dl>
      {item.presentation.description
        .split('\n\n')
        .filter(Boolean)
        .map((paragraph) => (
          <p key={paragraph} className={styles.description}>
            {paragraph}
          </p>
        ))}
    </>
  );
}

/** 管理列表选择、独立启停和窄屏焦点恢复；刷新只读本地状态。 */
export function ExtensionBrowser({ initial }: { readonly initial: ExtensionItem[] }): ReactElement {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(initial[0]?.id);
  const [reading, setReading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const revision = useRef(0);
  const sending = useRef(false);
  const back = useRef<HTMLButtonElement>(null);
  const names = useRef(new Map<string, HTMLButtonElement>());
  const keyword = query.trim().toLowerCase();
  const visibleItems = items.filter((item) => item.name.toLowerCase().includes(keyword));
  const current = visibleItems.find((item) => item.id === selected) ?? visibleItems[0];
  const draining = items.some((item) => item.stopping);

  /** 1、仅更新状态，保留用户当前阅读的条目与正在操作的焦点。 */
  function accept(parsed: ReturnType<typeof extensionStatesSchema.parse>): void {
    const states = new Map(parsed.map((state) => [state.id, state]));
    setItems((previous) => previous.map((item) => ({ ...item, ...states.get(item.id) })));
  }
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let loading = false;
    const cancelled = (): boolean => controller.signal.aborted;
    const isSending = (): boolean => sending.current;
    const refresh = async (): Promise<void> => {
      if (loading || isSending() || document.hidden || cancelled()) return;
      loading = true;
      const started = revision.current;
      try {
        const response = await fetch('/api/extensions', {
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (!response.ok) throw new Error();
        const result = (await response.json()) as { data: unknown };
        const { extensionStatesSchema } =
          await import('@jobhunter/recruitment/contracts/extensions');
        if (!cancelled() && revision.current === started && !isSending()) {
          accept(extensionStatesSchema.parse(result.data));
          setError('');
        }
      } catch {
        if (!cancelled() && revision.current === started)
          setError('扩展状态读取失败，请刷新重试。');
      } finally {
        loading = false;
        clearTimeout(timer);
        if (draining && !cancelled()) timer = setTimeout(() => void refresh(), 1500);
      }
    };
    const visible = (): void => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener('visibilitychange', visible);
    if (draining) void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [draining, pending]);

  /** 2、以服务器确认的状态更新开关，结果不明时重试相同目标值。 */
  async function toggle(item: ExtensionItem): Promise<void> {
    if (sending.current) return;
    sending.current = true;
    revision.current++;
    setPending(true);
    setError('');
    try {
      const response = await fetch('/api/extensions', {
        method: 'PATCH',
        headers: await mutationHeaders(),
        body: JSON.stringify({ id: item.id, enabled: !item.enabled }),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error();
      const result = (await response.json()) as { data: unknown };
      const { extensionStatesSchema } = await import('@jobhunter/recruitment/contracts/extensions');
      accept(extensionStatesSchema.parse(result.data));
      // 行业和平台开关均改变来源页，返回时不能沿用旧的导航快照。
      router.refresh();
    } catch {
      setError('未能确认扩展设置，请重试。');
    } finally {
      sending.current = false;
      setPending(false);
    }
  }
  useEffect(() => {
    if (reading && back.current?.offsetWidth) back.current.focus();
  }, [reading]);

  return (
    <>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <div className={styles.work} data-reading={reading}>
        <div className={styles.sidebar}>
          <input
            type="search"
            className={styles.search}
            aria-label="搜索扩展"
            placeholder="搜索扩展"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setReading(false);
            }}
          />
          <ul className={styles.list} aria-label="已安装扩展">
            {visibleItems.map((item) => (
              <li key={item.id} data-current={item.id === current?.id}>
                <button
                  type="button"
                  className={styles.select}
                  aria-pressed={item.id === current?.id}
                  aria-controls="extension-detail"
                  ref={(el) => {
                    if (el) names.current.set(item.id, el);
                    else names.current.delete(item.id);
                  }}
                  onClick={() => {
                    setSelected(item.id);
                    setReading(true);
                  }}
                >
                  <ExtensionIcon item={item} />
                  <span>
                    <strong>{item.name}</strong>
                    <ExtensionTags kind={item.kind} />
                  </span>
                </button>
                {item.stopping && (
                  <small role="status" className={styles.stopping}>
                    正在停用
                  </small>
                )}
                <button
                  type="button"
                  role="switch"
                  aria-label={`启用${item.name}`}
                  aria-checked={item.enabled}
                  aria-disabled={pending}
                  className={styles.toggle}
                  onClick={() => void toggle(item)}
                >
                  <span />
                </button>
              </li>
            ))}
          </ul>
          {visibleItems.length === 0 && <p role="status">没有匹配的扩展</p>}
        </div>
        {current && (
          <section className={styles.detail} id="extension-detail" aria-labelledby="extension-name">
            <button
              ref={back}
              className={styles.back}
              type="button"
              onClick={() => {
                setReading(false);
                requestAnimationFrame(() => names.current.get(current.id)?.focus());
              }}
            >
              <Icon name="chevronLeft" size={16} />
              扩展列表
            </button>
            <Details item={current} />
          </section>
        )}
      </div>
    </>
  );
}
