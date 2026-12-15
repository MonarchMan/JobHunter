'use client';

import NextScript from 'next/script.js';
import { useLayoutEffect, type ReactElement } from 'react';
import { finishStartup } from '../../../src/client/startup-clicks.js';

// NodeNext 将 Next 的 CommonJS 入口推断为模块对象，实际默认导出为脚本组件。
const Script = NextScript as unknown as typeof NextScript.default;

/** 当前 Next 在内联脚本执行后另起任务继续初始化路由。标记仅表示模块已加载，交互仍需等待水合。 */
export function ClientStartup(): ReactElement {
  useLayoutEffect(finishStartup, []);
  return (
    <Script id="react-dom-loaded" strategy="beforeInteractive">
      {"performance.mark('jobhunter:react-dom-loaded')"}
    </Script>
  );
}
