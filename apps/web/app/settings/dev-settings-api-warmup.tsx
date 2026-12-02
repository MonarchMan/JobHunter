'use client';

import { useEffect, useRef } from 'react';

/** 开发环境在设置页外壳挂载时预热保存路由，不等待响应或影响表单。 */
export function DevSettingsApiWarmup(): null {
  const started = useRef(false);
  useEffect(() => {
    // React 开发检查可能重放 Effect，同一次挂载只需发起一次预热。
    if (started.current) return;
    started.current = true;
    void fetch('/api/settings?warmup=1', { cache: 'no-store' }).catch(() => undefined);
  }, []);
  return null;
}
