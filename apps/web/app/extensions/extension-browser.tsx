'use client';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { readPage } from '../../src/client/query-client.js';
import { useRouter } from 'next/navigation.js';
import type { ExtensionItem } from '@jobhunter/recruitment/extensions';
import type { extensionStatesSchema } from '@jobhunter/recruitment/contracts/extensions';
import { mutationHeaders } from '../../src/client/csrf.js';
import { Icon } from '../components/ui-icon.js';
import { SwitchField } from '../components/forms/switch-field.js';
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

/** 插件正文只识别小节、列表和段落，内容始终作为纯文本呈现。 */
function ExtensionDescription({ text }: { readonly text: string }): ReactElement {
  return (
    <div className={styles.description}>
      {text.split('\n\n').map((block) => {
        if (!block.trim()) return null;
        if (block.startsWith('## ')) return <h3 key={block}>{block.slice(3)}</h3>;
        const lines = block.split('\n');
        if (lines.every((line) => line.startsWith('- '))) {
          return (
            <ul key={block}>
              {lines.map((line) => (
                <li key={line}>{line.slice(2)}</li>
              ))}
            </ul>
          );
        }
        return <p key={block}>{block}</p>;
      })}
    </div>
  );
}

/** 从平台与行业插件的同一份清单派生详情、属性和操作入口。 */
function Details({ item }: { readonly item: ExtensionItem }): ReactElement {
  const platform = item.kind === 'platform';
  const key = encodeURIComponent(item.id.slice(item.kind.length + 1));
  const extension = item.enabled ? '' : `&extension=${encodeURIComponent(item.id)}`;
  return (
    <>
      <div className={styles.heading}>
        <ExtensionIcon item={item} />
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
              href={
                platform
                  ? `/sources?channel=platform&provider=${key}${extension}`
                  : `/sources?industry=${key}${extension}`
              }
            >
              来源 › {platform ? '招聘平台' : '公司官网'}
            </NavigationLink>
            <NavigationLink
              href={
                platform
                  ? `/jobs?source=platform&provider=${key}${extension}`
                  : `/jobs?source=official${extension ? `?extension=${encodeURIComponent(item.id)}` : ''}`
              }
            >
              职位 › {platform ? '平台职位' : '官网职位'}
            </NavigationLink>
          </dd>
        </div>
      </dl>
      <ExtensionDescription text={item.presentation.description} />
    </>
  );
}

/** 管理列表选择、独立启停和窄屏焦点恢复；刷新只读本地状态。 */
export function ExtensionBrowser({
  initial,
  at,
}: {
  at: number;
  readonly initial: ExtensionItem[];
}): ReactElement {
  const router = useRouter();
  const client = useQueryClient();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(initial[0]?.id);
  const [reading, setReading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  const sending = useRef(false);
  const back = useRef<HTMLButtonElement>(null);
  const names = useRef(new Map<string, HTMLButtonElement>());
  const snapshot = useQuery({
    queryKey: ['extensions'],
    initialData: initial,
    initialDataUpdatedAt: at,
    enabled: !pending,
    queryFn: async ({ signal }) => {
      const data = await readPage<unknown>(
        '/api/extensions',
        AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      );
      const { extensionStatesSchema } = await import('@jobhunter/recruitment/contracts/extensions');
      return mergeStates(extensionStatesSchema.parse(data));
    },
    refetchInterval: (query) => (query.state.data?.some((item) => item.stopping) ? 1500 : false),
    refetchOnWindowFocus: true,
  });
  const items = at > snapshot.dataUpdatedAt ? initial : snapshot.data;
  useEffect(() => {
    if (at > snapshot.dataUpdatedAt)
      client.setQueryData(['extensions'], initial, { updatedAt: at });
  }, [client, initial, at, snapshot.dataUpdatedAt]);
  const keyword = query.trim().toLowerCase();
  const visibleItems = items.filter((item) => item.name.toLowerCase().includes(keyword));
  const current = visibleItems.find((item) => item.id === selected) ?? visibleItems[0];

  /** 1、仅更新状态，保留用户当前阅读的条目与正在操作的焦点。 */
  function mergeStates(parsed: ReturnType<typeof extensionStatesSchema.parse>): ExtensionItem[] {
    const states = new Map(parsed.map((state) => [state.id, state]));
    return initial.map((item) => ({ ...item, ...states.get(item.id) }));
  }
  /** 2、以服务器确认的状态更新开关，结果不明时重试相同目标值。 */
  async function toggle(item: ExtensionItem): Promise<void> {
    if (sending.current) return;
    sending.current = true;
    setPending(true);
    setError('');
    try {
      await client.cancelQueries({ queryKey: ['extensions'] });
      const response = await fetch('/api/extensions', {
        method: 'PATCH',
        headers: await mutationHeaders(),
        body: JSON.stringify({ id: item.id, enabled: !item.enabled }),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error();
      const result = (await response.json()) as { data: unknown };
      const { extensionStatesSchema } = await import('@jobhunter/recruitment/contracts/extensions');
      client.setQueryData(['extensions'], mergeStates(extensionStatesSchema.parse(result.data)));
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
      {(error || snapshot.isError) && (
        <p role="alert" className={styles.error}>
          {error || '扩展状态读取失败，请刷新重试。'}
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
                <SwitchField
                  label={`启用${item.name}`}
                  checked={item.enabled}
                  busy={pending}
                  onChange={() => void toggle(item)}
                />
              </li>
            ))}
          </ul>
          {visibleItems.length === 0 && <p role="status">没有匹配的扩展</p>}
        </div>
        {current && (
          <section
            key={current.id}
            className={styles.detail}
            id="extension-detail"
            aria-labelledby="extension-name"
          >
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
