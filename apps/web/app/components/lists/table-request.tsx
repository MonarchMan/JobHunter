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

/** 操作只在最近的作用域标记前台请求，不拦截后台刷新或页外导航。 */
const RequestContext = createContext<{
  pending: boolean;
  start: (action: () => void) => void;
} | null>(null);

/** 共享一组筛选控件与结果的请求生命周期；子表继承外层刷新而不影响兄弟表。 */
export function TableRequestScope({
  children,
  loading = false,
}: {
  children: ReactNode;
  loading?: boolean;
}): ReactElement {
  const parent = useContext(RequestContext);
  const [local, start] = useTransition();
  const pending = loading || local || Boolean(parent?.pending);
  const value = useMemo(() => ({ pending, start }), [pending, start]);
  return <RequestContext.Provider value={value}>{children}</RequestContext.Provider>;
}

/** 没有作用域的静态列表不启用请求跟踪。 */
export function useTableRequest(): React.ContextType<typeof RequestContext> {
  return useContext(RequestContext);
}

/** 把更新列表的路由操作加入作用域，保留原有历史和滚动语义。 */
export function useTableRouter(): Pick<
  ReturnType<typeof useRouter>,
  'push' | 'replace' | 'refresh'
> {
  const router = useRouter();
  const start = useTableRequest()?.start;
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
export function TableLink(
  props: Omit<ComponentProps<typeof NavigationLink>, 'href' | 'onNavigate'> & { href: string },
): ReactElement {
  const scope = useTableRequest();
  const router = useTableRouter();
  return (
    <NavigationLink
      {...props}
      {...(scope
        ? {
            onNavigate(event) {
              event.preventDefault();
              router.push(props.href, props.scroll === undefined ? {} : { scroll: props.scroll });
            },
          }
        : {})}
    />
  );
}
