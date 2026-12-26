import { createTemporaryDataRoot } from '@jobhunter/common/testing';
import { resolveAppConfig, resolveBootstrapConfig } from '@jobhunter/common/config/index';
import { HandlerRegistry } from '@jobhunter/common/tasks';
import { expect, it, vi } from 'vitest';
import { createProductionTaskApplication as webApplication } from '../../src/server/task-runtime.js';
import { createProductionTaskApplication as cliApplication } from '../../../cli/src/task-runtime.js';

for (const [name, create] of [
  ['Web', webApplication],
  ['CLI', cliApplication],
] as const) {
  it(`${name} 完整装配将 21 种任务类型归入同样的 11 条逻辑队列`, async () => {
    const root = await createTemporaryDataRoot('jobhunter-queue-composition-');
    const registration = vi.spyOn(HandlerRegistry.prototype, 'register');
    const bootstrap = resolveBootstrapConfig({
      cli: { dataRoot: root.path },
      environment: {},
      cwd: root.path,
    });
    const config = resolveAppConfig({ bootstrap, environment: {} });
    let application: ReturnType<typeof create> | undefined;
    try {
      application = create({
        dataRoot: root.path,
        periodicEnabled: false,
        mail: {
          modelMode: 'off',
          mailboxConfigPath: config.bootstrap.mailboxConfigPath.value,
          credentialPath: config.bootstrap.mailboxCredentialPath.value,
          credentialKeyPath: config.bootstrap.mailboxCredentialKeyPath.value,
        },
      });
      const groups = new Map<string, string[]>();
      for (const [handler] of registration.mock.calls) {
        const key = handler.queueKey ?? handler.taskType;
        groups.set(key, [...(groups.get(key) ?? []), handler.taskType]);
      }
      expect(registration.mock.calls).toHaveLength(21);
      expect(groups.size).toBe(11);
      expect([...groups.values()].flat()).not.toContain('ai.reply');
      expect(groups.get('match.scoring')?.sort()).toEqual(['match.score-batch', 'match.score-job']);
      expect(groups.get('platform.acquisition')?.sort()).toEqual([
        'platform.51job',
        'platform.boss',
        'platform.liepin',
        'platform.zhilian',
      ]);
      for (const [handler] of registration.mock.calls) {
        if (handler.queueKey === 'platform.acquisition') {
          expect(handler.defaultQueueConcurrency).toBe(4);
          expect(handler.executionAffinity).toBe(handler.taskType.replace('.', ':'));
          expect(handler.executionAffinityGroup).toBe('platform.cdp');
        }
      }
      expect(groups.get('file.io')?.sort()).toEqual([
        'maintenance.backup',
        'maintenance.cleanup',
        'platform.retention',
        'resume.artifact.purge',
        'resume.delete.confirmed',
        'resume.export.cleanup@v1',
        'resume.export.pdf@v1',
      ]);
      expect(groups.get('resume.profile.extract')).toEqual(['resume.profile.extract']);
      expect(groups.get('resume.polish')).toEqual(['resume.polish']);
      expect(groups.get('source.job-detail')).toEqual(['source.job-detail']);
    } finally {
      registration.mockRestore();
      await application?.close();
      await root.cleanup();
    }
  });
}
