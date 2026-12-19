import type { DestinationStream } from 'pino';
import { redactLogValue } from './redaction.js';

/** 仅显示标量，禁止把未知对象隐式转换成无意义文本。 */
function scalar(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : '';
}
/** 读取脱敏后的原因链，兼容线程诊断包装和聚合错误的首个分支。 */
function failureDetails(record: Readonly<Record<string, unknown>>): string[] {
  let current = record.error;
  let message = scalar(current);
  let code = scalar(record.code);
  for (let depth = 0; depth < 9 && current && typeof current === 'object'; depth++) {
    const error = current as Record<string, unknown>;
    message = scalar(error.message) || message;
    code = scalar(error.code) || code;
    current =
      error.cause ?? error.error ?? (Array.isArray(error.errors) ? error.errors[0] : undefined);
  }
  const details = [];
  if (record.errorCategory) details.push(`category=${scalar(record.errorCategory)}`);
  if (code) details.push(`code=${code}`);
  if (record.statusCode) details.push(`status=${scalar(record.statusCode)}`);
  if (message) {
    const [firstLine = ''] = String(redactLogValue(message)).split(/[\r\n]/u);
    if (firstLine) details.push(`message=${firstLine.slice(0, 240)}`);
  }
  if (typeof record.retryAt === 'number' && Number.isFinite(new Date(record.retryAt).getTime()))
    details.push(`retryAt=${new Date(record.retryAt).toISOString().replace(/\.\d+Z$/u, 'Z')}`);
  return details;
}

/** 控制台与 CLI 时间线共用单行展示，保留受限的失败原因。 */
export function formatLogLine(record: Readonly<Record<string, unknown>>): string {
  const level =
    Number(record.level) >= 50
      ? 'error'
      : Number(record.level) >= 40
        ? 'warn'
        : Number(record.level) >= 30
          ? 'info'
          : 'debug';
  const time = scalar(record.time).replace(/\.\d+Z$/u, 'Z');
  const event = scalar(record.event ?? record.msg) || 'unknown';
  const identity = [
    'taskType',
    'taskId',
    'attempt',
    'correlationId',
    'agentRunId',
    'modelRequestId',
  ]
    .filter((key) => record[key] !== undefined)
    .map((key) => `${key}=${String(record[key])}`);
  const parts = [time, level, event, ...identity];
  if (level === 'warn' || level === 'error') parts.push(...failureDetails(record));
  if (record.suppressed) parts.push(`suppressed=${scalar(record.suppressed)}`);
  return `${parts.join(' - ').replace(/[\r\n\t\u2028\u2029]+/gu, ' ')}\n`;
}
/** 仅对反复锁忙告警合并；上限与关闭汇总避免静默丢失和无界状态。 */
export function consoleDestination(
  destination: DestinationStream,
  pretty: boolean,
): DestinationStream & { flushSummary(): void } {
  let windowStart = 0,
    suppressed = 0;
  let latest: Record<string, unknown> = {};
  const write = (record: Record<string, unknown>): void => {
    destination.write(pretty ? formatLogLine(record) : `${JSON.stringify(record)}\n`);
  };
  const flushSummary = (): void => {
    if (suppressed) {
      write({ ...latest, suppressed });
      suppressed = 0;
    }
  };
  return {
    write(line) {
      const record = JSON.parse(line) as Record<string, unknown>;
      if (record.event === 'worker.queue_busy') {
        latest = record;
        if (Date.now() - windowStart < 30_000) {
          suppressed++;
          return;
        }
        flushSummary();
        windowStart = Date.now();
      }
      write(record);
    },
    flushSummary,
  };
}
