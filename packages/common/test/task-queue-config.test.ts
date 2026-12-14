import { describe, expect, it } from 'vitest';
import { resolveAppConfig, resolveBootstrapConfig } from '@jobhunter/common/config/index';

/** 仅解析配置，不创建数据目录或连接真实运行时。 */
const bootstrap = resolveBootstrapConfig({ environment: {}, cwd: process.cwd() });

describe('逻辑队列并发配置', () => {
  it('默认不覆盖类型额度，共享队列由调度器默认串行', () => {
    const config = resolveAppConfig({ bootstrap, environment: {} });
    expect(config.worker.taskQueueConcurrency).toEqual({ value: {}, source: 'default' });
    expect(config.worker.taskTypeConcurrency.value).toMatchObject({
      'source.sync': 3,
      'source.job-detail': 4,
      'source.health-check': 2,
    });
  });

  it('独立读取队列与类型额度，命令覆盖优先于环境配置', () => {
    const environment = {
      TASK_QUEUE_CONCURRENCY: '{"match.scoring":2,"file.io":1}',
      TASK_TYPE_CONCURRENCY: '{"match.score-job":1}',
    };
    const config = resolveAppConfig({ bootstrap, environment });
    expect(config.worker.taskQueueConcurrency).toEqual({
      value: { 'match.scoring': 2, 'file.io': 1 },
      source: 'environment',
    });
    expect(config.worker.taskTypeConcurrency.value).toEqual({ 'match.score-job': 1 });
    expect(
      resolveAppConfig({ bootstrap, environment, cli: { taskQueueConcurrency: { 'file.io': 2 } } })
        .worker.taskQueueConcurrency,
    ).toEqual({ value: { 'file.io': 2 }, source: 'cli' });
  });

  for (const value of ['{"file.io":0}', '{"file.io":33}', '{"file.io":"2"}', '{"":1}', '[]']) {
    it(`拒绝无效队列额度 ${value}`, () => {
      expect(() =>
        resolveAppConfig({ bootstrap, environment: { TASK_QUEUE_CONCURRENCY: value } }),
      ).toThrow('task queue concurrency');
    });
  }
});
