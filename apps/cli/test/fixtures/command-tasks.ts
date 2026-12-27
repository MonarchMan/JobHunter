import { vi } from 'vitest';

// 在 CLI 入口之前按需导入，保留任务入队和查询，模拟执行和等待。真实领取由 embedded-tasks 覆盖。
vi.mock(import('@jobhunter/common/task-host-runtime'), async (original) => ({
  ...(await original()),
  ensureConfiguredTaskHost: vi.fn(() => Promise.resolve()),
  allowConfiguredTask: vi.fn(() => Promise.resolve()),
}));

vi.mock(import('@jobhunter/recruitment/source-management-service'), async (original) => {
  const actual = await original();
  return {
    ...actual,
    TaskWaitService: class extends actual.TaskWaitService {
      readonly projection: ConstructorParameters<typeof actual.TaskWaitService>[0];
      constructor(...args: ConstructorParameters<typeof actual.TaskWaitService>) {
        super(...args);
        this.projection = args[0];
      }
      override wait(
        taskId: Parameters<InstanceType<typeof actual.TaskWaitService>['wait']>[0],
        signal: AbortSignal,
      ): ReturnType<InstanceType<typeof actual.TaskWaitService>['wait']> {
        signal.throwIfAborted();
        const task = this.projection.get(taskId);
        return Promise.resolve(task ? { ...task, status: 'succeeded' as const } : null);
      }
    },
  };
});
