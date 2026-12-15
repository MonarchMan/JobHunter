import { setTimeout } from 'node:timers/promises';
import { Suspense, type ReactElement } from 'react';

/** 已就绪的大段 HTML 放在流式边界中仍可能被拆到占位之后。仅在下一轮仍需等待时启用边界。 */
export async function renderSection<T extends ReactElement | null>(
  content: Promise<T>,
  fallback: ReactElement | null,
): Promise<T | ReactElement> {
  const ready = await Promise.race([content, setTimeout(0)]);
  // 空区块可以正常返回 null。只有定时器返回 undefined，此时继续等待原查询。
  if (ready !== undefined) return ready;
  return <Suspense fallback={fallback}>{content}</Suspense>;
}
