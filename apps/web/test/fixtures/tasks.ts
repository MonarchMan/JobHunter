import { utcInstant, type Clock } from '@jobhunter/common/domain';
import type { TaskHandlerContext } from '@jobhunter/common/tasks';

/** 用例内每次读时钟递增，版本和任务的先后关系不受真实计时精度影响。 */
export function testClock(): Clock {
  let now = 1_800_000_000_000;
  return { now: () => utcInstant(++now) };
}

/** 无外部服务的本地任务上下文，按需替换日志或时钟。 */
export function testContext(clock = testClock()): TaskHandlerContext {
  const ignore = (): void => undefined;
  return {
    signal: new AbortController().signal,
    clock,
    logger: { info: ignore, warn: ignore, error: ignore },
    services: {},
  };
}
