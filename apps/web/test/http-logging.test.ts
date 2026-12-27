import { mkdtemp, readFile, rm, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createSafeLogger, queryLogFiles } from '@jobhunter/common/logging';
import { getWebLogger } from '../src/server/logging.js';
import { errorResponse } from '../src/server/http.js';
import { interviewErrorResponse } from '../src/server/interview-http.js';
import { TaskExecutionError } from '@jobhunter/common/tasks';

vi.mock('../src/server/logging.js', () => ({ getWebLogger: vi.fn() }));

describe('HTTP diagnostic correlation', () => {
  it('records matching 500 and 503 IDs with safe request and error details', async () => {
    const root = await mkdtemp(join(tmpdir(), 'jobhunter-http-log-'));
    const logger = createSafeLogger({
      logFile: join(root, 'http.log'),
      stderr: {
        write() {
          /* 测试不向终端输出。 */
        },
      },
    });
    vi.mocked(getWebLogger).mockResolvedValue(logger);
    const token = 'jh-secret-http-fixture';
    try {
      for (const [error, status] of [
        [new Error(`token=${token}`), 500],
        [new Error('wrapped', { cause: new Error('JOBHUNTER_DATABASE_MAINTENANCE') }), 503],
        [Object.assign(new Error('database busy'), { code: 'SQLITE_BUSY' }), 503],
        [new TaskExecutionError('network_temporary', 'test'), 503],
      ] as const) {
        const respond =
          error instanceof TaskExecutionError ? interviewErrorResponse : errorResponse;
        const response = await respond(
          error,
          new Request(`http://localhost/api/jobs?token=${token}`),
        );
        const body = (await response.json()) as { error: { correlationId: string } };
        expect(response.status).toBe(status);
        if (status === 503 && !(error instanceof TaskExecutionError))
          expect(response.headers.get('Retry-After')).toBe('5');
        expect(JSON.stringify(body)).not.toContain(token);
        expect(JSON.stringify(body)).not.toMatch(/stack|database busy/);
        const lines = (await readFile(join(root, 'http.log'), 'utf8'))
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line) as { correlationId: string; error: { stack: string } });
        const record = lines.find((row) => row.correlationId === body.error.correlationId);
        expect(record).toMatchObject({ method: 'GET', path: '/api/jobs', statusCode: status });
        expect(record?.error.stack).toContain('http-logging.test.ts');
        expect(JSON.stringify(record)).not.toContain(token);
      }
    } finally {
      await logger.close();
      await rm(root, { recursive: true, force: true });
    }
  });
});

const load = vi.hoisted(() => vi.fn());
vi.mock('@jobhunter/common/config/index', () => ({ loadRuntimeAppConfig: load }));

it('retries configuration and file initialization before caching the recovered Web logger', async () => {
  const { getWebLogger: realLogger } = await vi.importActual<{ getWebLogger: typeof getWebLogger }>(
    '../src/server/logging.js',
  );
  const root = await mkdtemp(join(tmpdir(), 'jh-web-log-'));
  const logs = join(root, 'logs');
  const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  try {
    load.mockRejectedValueOnce(new Error('unavailable')).mockResolvedValue({
      bootstrap: { dataRoot: { value: root } },
      logLevel: { value: 'info' },
    });
    await (await realLogger()).close();
    await writeFile(logs, 'blocked');
    await (await realLogger()).close();
    await rm(logs);
    const logger = await realLogger();
    expect(await realLogger()).toBe(logger);
    logger.error('web.request_failed', { correlationId: 'recovered' });
    await logger.close();
    expect(await readdir(logs)).toHaveLength(1);
    expect((await queryLogFiles(root, { correlationId: 'recovered' })).events).toHaveLength(1);
    expect(load).toHaveBeenCalledTimes(3);
  } finally {
    stderr.mockRestore();
    Reflect.deleteProperty(globalThis, '__jobhunterWebLogger');
    await rm(root, { recursive: true, force: true });
  }
});
