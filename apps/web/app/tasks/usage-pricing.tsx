'use client';
import { useEffect, useState, type ReactElement, type SubmitEvent } from 'react';
import type { ManagedPrice, PriceSetting } from '@jobhunter/common/config/pricing-settings';
import { useSearchParams } from 'next/navigation.js';
import { Pagination } from '../components/lists/pagination.js';
import { mutationHeaders } from '../../src/client/csrf.js';
import { Icon } from '../components/ui-icon.js';
import styles from './usage-pricing.module.css';

const tableFields = [
  ['inputPrice', '新增输入'],
  ['outputPrice', '输出'],
  ['cacheReadPrice', '缓存命中'],
  ['cacheWritePrice', '缓存写入'],
] as const;
const fields = [...tableFields, ['cacheWrite1hPrice', '一小时缓存写入']] as const;
/** 单价保留有效数字，避免报价计算中的浮点尾数撑宽列表。 */
const priceFormat = new Intl.NumberFormat('zh-CN', {
  maximumSignificantDigits: 15,
  useGrouping: false,
});

/** 价格目录只在进入管理页后加载，留空的单价继承当前配置。 */
export function UsagePricing({ pageSize }: { pageSize: number }): ReactElement {
  const [rows, setRows] = useState<ManagedPrice[] | null>(null);
  const search = useSearchParams();
  const query = search.get('priceQuery') ?? '';
  const [edit, setEdit] = useState<ManagedPrice | 'new' | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/settings/pricing', { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const body = (await response.json()) as { data: ManagedPrice[] };
        if (!controller.signal.aborted) setRows(body.data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('无法读取定价。');
      });
    return () => {
      controller.abort();
    };
  }, []);
  async function save(event: SubmitEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const rates: PriceSetting['rates'] = {};
    const reset = event.nativeEvent.submitter?.getAttribute('value') === 'reset';
    for (const [key] of fields) {
      const text = form.get(key);
      if (!reset && typeof text === 'string' && text.trim()) rates[key] = Number(text);
    }
    if (edit === 'new' && !Object.keys(rates).length) {
      setError('请至少填写一项单价。');
      return;
    }
    await update('PATCH', {
      provider: form.get('provider'),
      model: form.get('model'),
      currency: form.get('currency'),
      rates,
    });
  }
  /** 删除按报价身份提交；操作完成后直接使用配置层返回的最新目录。 */
  async function remove({ provider, model, currency }: ManagedPrice): Promise<void> {
    if (window.confirm(`删除 ${provider} 的 ${model}（${currency}）定价？`))
      await update('DELETE', { provider, model, currency });
  }
  async function update(method: 'PATCH' | 'DELETE', entry: object): Promise<void> {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/settings/pricing', {
        method,
        headers: await mutationHeaders(),
        body: JSON.stringify(entry),
      });
      if (!response.ok) throw Error();
      const body = (await response.json()) as { data: ManagedPrice[] };
      setRows(body.data);
      setEdit(null);
    } catch {
      setError(
        method === 'DELETE' ? '删除定价失败，请重试。' : '保存失败，请检查供应商主机、模型和单价。',
      );
    } finally {
      setBusy(false);
    }
  }
  const matches = rows?.filter((item) =>
    (item.provider + ' ' + item.model).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const totalPages = Math.max(1, Math.ceil((matches?.length ?? 0) / pageSize));
  const requestedPage = Number(search.get('pricePage'));
  const page = Number.isSafeInteger(requestedPage)
    ? Math.min(totalPages, Math.max(1, requestedPage))
    : 1;
  function priceHref(nextPage: number, nextQuery = query): string {
    const params = new URLSearchParams(search.toString());
    if (nextPage === 1) params.delete('pricePage');
    else params.set('pricePage', String(nextPage));
    if (nextQuery) params.set('priceQuery', nextQuery);
    else params.delete('priceQuery');
    return '/tasks?' + params.toString();
  }
  const row = edit && edit !== 'new' ? edit : null;
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {edit ? (
        <form className={styles.priceForm} onSubmit={(event) => void save(event)}>
          <h2>{row ? '编辑定价' : '新增定价'}</h2>
          <label>
            供应商主机
            <input
              required
              name="provider"
              readOnly={!!row}
              defaultValue={row?.provider}
              placeholder="api.example.com"
            />
          </label>
          <label>
            模型
            <input required name="model" readOnly={!!row} defaultValue={row?.model} />
          </label>
          <label>
            计价币种
            {row ? (
              <input name="currency" readOnly value={row.currency} />
            ) : (
              <select name="currency">
                <option>USD</option>
                <option>CNY</option>
              </select>
            )}
          </label>
          <fieldset>
            <legend>每百万 Tokens 单价</legend>
            {fields.map(([key, label], index) => (
              <label key={key}>
                {label}
                <input
                  name={key}
                  type="number"
                  min="0"
                  step="any"
                  defaultValue={row?.rates[key]}
                  placeholder={
                    row?.defaults[index] != null
                      ? '默认 ' + String(row.defaults[index])
                      : '使用默认价'
                  }
                />
              </label>
            ))}
          </fieldset>
          <div className={styles.formActions}>
            <button disabled={busy} type="submit">
              保存
            </button>
            {row && Object.keys(row.rates).length > 0 && (
              <button
                className="button-secondary"
                disabled={busy}
                formNoValidate
                type="submit"
                value="reset"
              >
                恢复默认定价
              </button>
            )}
            <button
              disabled={busy}
              className="button-secondary"
              type="button"
              onClick={() => {
                setEdit(null);
                setError('');
              }}
            >
              取消
            </button>
          </div>
        </form>
      ) : (
        <section aria-label="定价目录" className={styles.catalog}>
          <div className={styles.toolbar}>
            <h2>模型定价{matches && <small> · {matches.length}</small>}</h2>
            <span>每百万 Tokens</span>
            <input
              type="search"
              aria-label="搜索供应商或模型"
              placeholder="搜索供应商或模型"
              value={query}
              onChange={(e) => {
                window.history.replaceState(null, '', priceHref(1, e.target.value));
              }}
            />
            <button
              type="button"
              className="button-secondary"
              disabled={!rows || busy}
              onClick={() => {
                setEdit('new');
              }}
            >
              新增定价
            </button>
          </div>
          {!rows && !error && <p role="status">正在加载定价…</p>}
          {matches?.length === 0 && <p>没有匹配的定价</p>}
          {matches && matches.length > 0 && (
            <div className={styles.tableScroll}>
              <table aria-label="模型定价">
                <thead>
                  <tr>
                    <th scope="col">模型</th>
                    <th scope="col">币种</th>
                    {tableFields.map(([key, label]) => (
                      <th key={key} scope="col">
                        {label}
                      </th>
                    ))}
                    <th scope="col">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {matches.slice((page - 1) * pageSize, page * pageSize).map((item) => (
                    <tr key={JSON.stringify([item.provider, item.model, item.currency])}>
                      <th scope="row">{item.model}</th>
                      <td>{item.currency}</td>
                      {tableFields.map(([key], index) => {
                        const price = item.rates[key] ?? item.defaults[index];
                        return <td key={key}>{price == null ? '—' : priceFormat.format(price)}</td>;
                      })}
                      <td>
                        <div className={styles.rowActions}>
                          <button
                            type="button"
                            disabled={busy}
                            className="button-secondary"
                            aria-label={`编辑 ${item.model}（${item.provider}，${item.currency}）`}
                            onClick={() => {
                              setEdit(item);
                              setError('');
                            }}
                          >
                            <Icon name="edit" size={16} />
                          </button>
                          <button
                            disabled={busy}
                            type="button"
                            className="button-secondary"
                            aria-label={`删除 ${item.model}（${item.provider}，${item.currency}）`}
                            onClick={() => void remove(item)}
                          >
                            <Icon name="trash" size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {matches && matches.length > 0 && (
            <Pagination
              currentPage={page}
              totalPages={totalPages}
              total={matches.length}
              pageSize={pageSize}
              pageParameter="pricePage"
              sizeParameter="pricePageSize"
              label="模型定价分页"
              createHref={priceHref}
            />
          )}
        </section>
      )}
    </>
  );
}
