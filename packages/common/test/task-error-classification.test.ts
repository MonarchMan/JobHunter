import { assertExamples } from '../../../scripts/test/examples.js';
import { expect, it } from 'vitest';
import { classifyTaskError } from '../src/tasks/scheduling/retry-policy.js';
import { AgentRuntimeError, ModelRequestPersistenceError } from '../src/agent/errors.js';
import { mapAgentRuntimeError } from '../src/tasks/scheduling/error-mapping.js';
import { threadStorageFailure } from '../src/tasks/execution/thread-storage-error.js';
import { sqliteMaintenanceMessage } from '../src/persistence/maintenance-gate.js';

assertExamples([
  'SQLITE_BUSY',
  'SQLITE_BUSY_SNAPSHOT',
  'SQLITE_LOCKED',
  'SQLITE_LOCKED_SHAREDCACHE',
])('retries direct and wrapped %s without exposing database details', (code) => {
  const databaseError = Object.assign(new Error('private SQL'), { code });
  for (const error of [databaseError, new Error('repository failure', { cause: databaseError })]) {
    const classified = classifyTaskError(error);
    expect(classified).toMatchObject({ category: 'io_temporary', retryable: true, cause: error });
    expect(classified.safeSummary).not.toContain('private SQL');
  }
});

it('terminates cyclic cause chains and does not retry unrelated SQLite errors', () => {
  const error = Object.assign(new Error('corrupt'), { code: 'SQLITE_CORRUPT' });
  error.cause = error;
  expect(classifyTaskError(error).category).toBe('permanent');
});

assertExamples(['SQLITE_BUSY', 'SQLITE_LOCKED', sqliteMaintenanceMessage])(
  'does not reinterpret nonretryable tool diagnostics as storage recovery: %s',
  (code) => {
    const cause = Object.assign(new Error(code), { code });
    const toolError = new AgentRuntimeError('tool_error', 'Tool failed.', false, { cause });
    for (const error of [toolError, mapAgentRuntimeError(toolError, 'test')]) {
      expect(classifyTaskError(error).category).toBe('permanent');
      expect(threadStorageFailure(error)).toBeUndefined();
    }
    expect(toolError.cause).toBe(cause);
    expect(threadStorageFailure(cause)).toBe(code);
  },
);

assertExamples(['SQLITE_BUSY', 'SQLITE_LOCKED', sqliteMaintenanceMessage])(
  'retains ledger diagnostics without reclassifying %s as recoverable storage failure',
  (code) => {
    const cause = Object.assign(new Error(code), { code });
    const ledgerError = new ModelRequestPersistenceError('request-1', 'completed', { cause });
    for (const error of [ledgerError, new Error('wrapped', { cause: ledgerError })]) {
      expect(classifyTaskError(error)).toMatchObject({
        category: 'permanent',
        retryable: false,
        cause: error,
      });
      expect(threadStorageFailure(error)).toBeUndefined();
      expect(classifyTaskError(error).safeSummary).toContain('账本保存失败');
    }
    expect(ledgerError.cause).toBe(cause);
    expect(mapAgentRuntimeError(ledgerError, '职位分析')).toMatchObject({
      category: 'permanent',
      retryable: false,
      cause: ledgerError,
    });
    expect(threadStorageFailure(cause)).toBe(code);
  },
);
