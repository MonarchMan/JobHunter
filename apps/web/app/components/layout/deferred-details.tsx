'use client';

import { useState, type ReactElement, type ReactNode } from 'react';

/** 首次打开前不挂载昂贵的控件；再收起只隐藏，保留未提交的输入。 */
export function DeferredDetails({
  open,
  summary,
  children,
  className,
}: Readonly<{
  open: boolean;
  summary: string;
  children: ReactNode;
  className?: string | undefined;
}>): ReactElement {
  const [visited, setVisited] = useState(false);
  return (
    <details
      open={open}
      className={className}
      onToggle={(event) => {
        if (event.currentTarget.open) setVisited(true);
      }}
    >
      <summary
        onClick={() => {
          // 鼠标和键盘激活时即可开始加载，原生 toggle 仍覆盖浏览器自行展开的情况。
          if (!visited && !open) setVisited(true);
        }}
      >
        {summary}
      </summary>
      {open || visited ? children : null}
    </details>
  );
}
