import { describe, expect, it } from 'vitest';
import {
  resolveRuntimeText,
  resolveAppConfig,
  resolveBootstrapConfig,
} from '@jobhunter/common/config/index';

/** 仅解析配置，不创建数据目录或连接真实运行时。 */
const bootstrap = resolveBootstrapConfig({ environment: {}, cwd: process.cwd() });

describe('逻辑队列并发配置', () => {
  it('默认配置不覆盖处理器声明的共享队列额度，保留来源类型额度', () => {
    const config = resolveAppConfig({ bootstrap, environment: {} });
    expect(config.worker.taskQueueConcurrency).toEqual({ value: {}, source: 'default' });
    expect(config.worker.taskTypeConcurrency.value).toMatchObject({
      'source.sync': 3,
      'source.job-detail': 4,
      'source.health-check': 2,
    });
  });

  it('任务与队列分别按键继承，局部线程池设置保留其余默认值', () => {
    const input = { workspaceRoot: process.cwd(), environment: {} };
    const text =
      '[worker.queues]\n"match.scoring"=2\n[worker.concurrency]\n"source.sync"=8\n[worker.threadPool]\nmaxActiveTasks=12';
    const { worker } = resolveRuntimeText(input, '', text);
    expect(worker.taskQueueConcurrency).toEqual({ value: { 'match.scoring': 2 }, source: 'toml' });
    expect(worker.taskTypeConcurrency.value).toEqual({
      'source.sync': 8,
      'source.job-detail': 4,
      'source.health-check': 2,
    });
    expect(worker.threadPool?.value).toMatchObject({ maxActiveTasks: 12, maxTasksPerThread: 4 });
    expect(
      resolveRuntimeText(
        { ...input, cli: { taskQueueConcurrency: { 'match.scoring': 3 } } },
        '',
        text,
      ).worker.taskQueueConcurrency,
    ).toEqual({ value: { 'match.scoring': 3 }, source: 'cli' });
  });

  it('拒绝无效 TOML 且不回显配置原文', () => {
    for (const text of [
      '[worker.queues]\n"file.io"=0',
      '[worker.queues]\n"file.io"=33',
      '[worker.queues]\n"file.io"="2"',
      '[worker.queues]\nfile.io=2',
      '[worker.threadPool]\nminThreads=6\nmaxThreads=2',
      '[model]\napiKey="secret"',
      '[model]\nmodel="secret',
    ]) {
      const read = (): unknown =>
        resolveRuntimeText({ workspaceRoot: process.cwd(), environment: {} }, '', text);
      expect(read).toThrow(/config\.toml/);
      expect(read).not.toThrow(/secret/);
    }
  });
});
