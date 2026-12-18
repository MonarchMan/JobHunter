'use client';

import {
  createContext,
  useContext,
  useMemo,
  useTransition,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation.js';
import { NavigationLink } from '../layout/navigation-pending.js';

/** 发起请求的控件只订阅稳定的 start，等待状态变化只通知按钮和结果区。 */
const StartContext = createContext<((action: () => void) => void) | null>(null);
const PendingContext = createContext(false);
type TableRouter = Pick<ReturnType<typeof useRouter>, 'push' | 'replace' | 'refresh'>;
const LocalRouter = createContext<TableRouter | null>(null);

/** 共享一组筛选控件与结果的请求生命周期；子表继承外层刷新而不影响兄弟表。 */
export function TableRequestScope({
  children,
  loading = false,
  navigation,
}: {
  children: ReactNode;
  loading?: boolean;
  navigation?: TableRouter;
}): ReactElement {
  const parent = useContext(PendingContext);
  const [local, start] = useTransition();
  const scope = (
    <StartContext.Provider value={start}>
      <PendingContext.Provider value={loading || local || parent}>
        {children}
      </PendingContext.Provider>
    </StartContext.Provider>
  );
  return navigation ? (
    <LocalRouter.Provider value={navigation}>{scope}</LocalRouter.Provider>
  ) : (
    scope
  );
}

/** 没有作用域的静态列表不启用请求跟踪。 */
export function useTablePending(): boolean {
  return useContext(PendingContext);
}

/** 把更新列表的路由操作加入作用域，保留原有历史和滚动语义。 */
export function useTableRouter(): Pick<
  ReturnType<typeof useRouter>,
  'push' | 'replace' | 'refresh'
> {
  const next = useRouter();
  const router = useContext(LocalRouter) ?? next;
  const start = useContext(StartContext);
  return useMemo(
    () =>
      start
        ? {
            push: (href, options) => {
              start(() => {
                router.push(href, options);
              });
            },
            replace: (href, options) => {
              start(() => {
                router.replace(href, options);
              });
            },
            refresh: () => {
              start(() => {
                router.refresh();
              });
            },
          }
        : router,
    [router, start],
  );
}

/** 仅接管正常的同页列表导航；保留链接的地址、新标签页与修饰键语义。 */
export function TableLink({
  local,
  pendingUnderline = false,
  ...props
}: Omit<ComponentProps<typeof NavigationLink>, 'href' | 'onNavigate'> & {
  href: string;
  local?: boolean;
}): ReactElement {
  const scope = useContext(StartContext);
  const router = useTableRouter();
  return (
    <NavigationLink
      {...props}
      pendingUnderline={pendingUnderline}
      {...(scope || local
        ? {
            onNavigate(event) {
              event.preventDefault();
              if (local) {
                window.history.pushState(null, '', props.href);
                return;
              }
              router.push(props.href, props.scroll === undefined ? {} : { scroll: props.scroll });
            },
          }
        : {})}
    />
  );
}
