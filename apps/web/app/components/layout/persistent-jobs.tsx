'use client';

import { Activity, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { usePathname } from 'next/navigation.js';

/** Next 并行插槽只保留访问过的职位列表。隐藏时 React 暂停副作用，超时卸载组件。 */
export function PersistentJobs({ children }: { children: ReactNode }): ReactElement | null {
  const active = usePathname() === '/jobs';
  const [retained, setRetained] = useState(active);
  useEffect(() => {
    if (active) {
      setRetained(true);
      return;
    }
    if (!retained) return;
    const timer = window.setTimeout(() => {
      setRetained(false);
    }, 180_000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [active, retained]);
  if (!active && !retained) return null;
  return <Activity mode={active ? 'visible' : 'hidden'}>{children}</Activity>;
}
