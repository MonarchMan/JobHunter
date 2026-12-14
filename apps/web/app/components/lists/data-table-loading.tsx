'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { trackTableLoadingPosition } from './table-loading-position.js';
import { TableRequestScope, useTableRequest } from './table-request.js';
import styles from './data-table.module.css';

/** 视觉类延迟应用；自定义类只替换外观，不绕过键盘、指针和辅助技术保护。 */
interface LoadingProps {
  children: ReactNode;
  loading?: boolean;
  loadingClassName?: string | undefined;
}

/** 表体与分页的公共请求边界，可用于 DataTable 或带 data-table-scroll 的原生表格。 */
export function DataTableLoading({ loading = false, ...props }: LoadingProps): ReactElement {
  return (
    <TableRequestScope loading={loading}>
      <LoadingSurface {...props} />
    </TableRequestScope>
  );
}

/** 立即冻结旧结果，仅延迟视觉反馈；结束或卸载时取消尚未显示的遮罩。 */
function LoadingSurface({ children, loadingClassName = styles.mask }: LoadingProps): ReactElement {
  const busy = Boolean(useTableRequest()?.pending);
  const [visible, setVisible] = useState(false);
  const surface = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!busy || !visible || loadingClassName !== styles.mask || !surface.current) return;
    return trackTableLoadingPosition(surface.current);
  }, [busy, visible, loadingClassName, children]);
  useEffect(() => {
    if (!busy) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setVisible(true);
    }, 150);
    return () => {
      window.clearTimeout(timer);
    };
  }, [busy]);
  return (
    <div data-table-results aria-busy={busy}>
      <div ref={surface} inert={busy} className={busy && visible ? loadingClassName : undefined}>
        {children}
      </div>
    </div>
  );
}
