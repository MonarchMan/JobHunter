'use client';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type SubmitEvent,
} from 'react';
import type { ManagedPrice, PriceSetting } from '@jobhunter/common/config/pricing-settings';
import { useSearchParams } from 'next/navigation.js';
import { parsePageSize } from '../../src/shared/page-size.js';
import { NumberField } from '../components/forms/number-field.js';
import { SelectField } from '../components/forms/select-field.js';
import { DataTable } from '../components/lists/data-table.js';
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
/** 列表展示最多四位小数，编辑和计费使用原始单价。 */
const priceFormat = new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: 4,
  useGrouping: false,
});

/** 价格目录只在进入管理页后加载，留空的单价继承当前配置。 */
export function UsagePricing(): ReactElement {
  const [rows, setRows] = useState<ManagedPrice[] | null>(null);
  const search = useSearchParams();
  const pageSize = parsePageSize(search.get('pricePageSize'));
  const query = search.get('priceQuery') ?? '';
  const [edit, setEdit] = useState<ManagedPrice | 'new' | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const origin = useRef<{ button: HTMLButtonElement; top: number } | null>(null);
  // 1、列表与表单共用地址。切换到表单时从标题开始阅读，避免继承列表的滚动位置。
  useLayoutEffect(() => {
    if (edit) {
      title.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    const previous = origin.current;
    if (!previous) return;
    origin.current = null;
    // 2、保留目录节点以恢复横向滚动。恢复默认后若原报价消失，回到新增入口。
    if (previous.button.isConnected) {
      previous.button.focus({ preventScroll: true });
      window.scrollTo({ top: previous.top, behavior: 'instant' });
    } else {
      add.current?.focus();
    }
  }, [edit]);
  useLayoutEffect(() => {
    if (!error || !alert.current) return;
    alert.current.focus({ preventScroll: true });
    alert.current.scrollIntoView({ block: 'center' });
  }, [error]);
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
  /** 写入后始终使用最新目录，筛选词变化不重建行操作。 */
  const update = useCallback(async function update(
    method: 'PATCH' | 'DELETE',
    entry: object,
  ): Promise<void> {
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
  }, []);
  const beginEdit = useCallback((item: ManagedPrice | 'new', button: HTMLButtonElement) => {
    origin.current = { button, top: window.scrollY };
    setEdit(item);
    setError('');
  }, []);
  /** 删除按报价身份提交；操作完成后直接使用配置层返回的最新目录。 */
  const remove = useCallback(
    async function remove({ provider, model, currency }: ManagedPrice): Promise<void> {
      if (window.confirm(`删除 ${provider} 的 ${model}（${currency}）定价？`))
        await update('DELETE', { provider, model, currency });
    },
    [update],
  );
  const keyword = query.trim().toLowerCase();
  const matches = rows?.filter((item) =>
    (item.provider + ' ' + item.model).toLowerCase().includes(keyword),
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
      {error && (
        <p ref={alert} role="alert" tabIndex={-1}>
          {error}
        </p>
      )}
      {edit && (
        <form className={styles.priceForm} onSubmit={(event) => void save(event)}>
          <h2 ref={title} tabIndex={-1}>
            {row ? '编辑定价' : '新增定价'}
          </h2>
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
            <SelectField
              name="currency"
              label="计价币种"
              defaultValue={row?.currency ?? 'USD'}
              disabled={!!row || busy}
              options={[
                { value: 'USD', label: 'USD' },
                { value: 'CNY', label: 'CNY' },
              ]}
            />
          </label>
          <fieldset>
            <legend>每百万 Tokens 单价</legend>
            {fields.map(([key, label], index) => (
              <div className={styles.rate} key={key}>
                <label htmlFor={key}>{label}</label>
                <NumberField
                  id={key}
                  label={label}
                  name={key}
                  min={0}
                  step="any"
                  inputMode="decimal"
                  defaultValue={row?.rates[key]}
                  placeholder={
                    row?.defaults[index] != null
                      ? '默认 ' + String(row.defaults[index])
                      : '使用默认价'
                  }
                />
              </div>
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
      )}
      <section aria-label="定价目录" className={styles.catalog} hidden={!!edit}>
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
            ref={add}
            type="button"
            className="button-secondary"
            disabled={!rows || busy}
            onClick={(event) => {
              beginEdit('new', event.currentTarget);
            }}
          >
            新增定价
          </button>
        </div>
        {(matches !== undefined || !error) && (
          <DataTable
            loading={!rows || busy}
            label="模型定价"
            columns={['模型', '币种', ...tableFields.map(([, label]) => label), '操作']}
            tableClassName={styles.prices}
            empty={
              !matches ? (
                <span className="sr-only">正在加载定价…</span>
              ) : (
                matches.length === 0 && '没有匹配的定价'
              )
            }
            pagination={
              matches?.length
                ? {
                    currentPage: page,
                    totalPages,
                    total: matches.length,
                    pageSize,
                    pageParameter: 'pricePage',
                    sizeParameter: 'pricePageSize',
                    label: '模型定价分页',
                    local: true,
                    createHref: priceHref,
                  }
                : undefined
            }
          >
            {matches?.slice((page - 1) * pageSize, page * pageSize).map((item) => (
              <PriceRow
                key={JSON.stringify([item.provider, item.model, item.currency])}
                item={item}
                busy={busy}
                edit={beginEdit}
                remove={remove}
              />
            ))}
          </DataTable>
        )}
      </section>
    </>
  );
}

/** 搜索只改变可见行集合，复用保留行的价格格式化结果和操作按钮。 */
const PriceRow = memo(function PriceRow({
  item,
  busy,
  edit,
  remove,
}: {
  item: ManagedPrice;
  busy: boolean;
  edit: (item: ManagedPrice, button: HTMLButtonElement) => void;
  remove: (item: ManagedPrice) => Promise<void>;
}): ReactElement {
  return (
    <tr>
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
            onClick={(event) => {
              edit(item, event.currentTarget);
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
  );
});
