import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, opendir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { PlatformProviderKey } from '../contracts/index.js';
import type { PlatformResponseDiagnostic } from '../application/response-diagnostics.js';

const managedFile = /^platform-failure-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.json$/u;
const sensitive =
  /auth|cookie|token|password|secret|sign|session|security|encrypt|headers|user|account|keyword|phone|mobile|email|contact|resume|(^|api)key|^(?:lid|sid|uuid|traceid|requestid)$/iu;
const publicField =
  /^(?:code|status|statusCode|errorCode|jobId|companyId|coId|jobName|companyName|title|city|page|pageNo|pageNum|pageSize|total|totalCount)$/iu;

/** 只保留业务结构和白名单短值，未知自由文本可能夹带私有链接、凭据或内嵌 JSON。 */
function diagnosticBody(body: string): string {
  const bytes = Buffer.byteLength(body);
  const summary = (kind: string): string =>
    JSON.stringify({ kind, bytes, sha256: createHash('sha256').update(body).digest('hex') });
  if (bytes > 2 * 1024 * 1024) return summary('oversize');
  if (!/^\s*[[{]/u.test(body)) return summary(/^\s*</u.test(body) ? 'html' : 'text');
  let budget = 50_000;
  function project(value: unknown, key: string, depth: number): unknown {
    if (--budget < 0 || depth > 16) throw new RangeError('Diagnostic body limit');
    if (sensitive.test(key.replaceAll(/[_-]/gu, ''))) return '[REDACTED]';
    if (value === null || typeof value === 'boolean') return value;
    if (Array.isArray(value)) return value.map((item: unknown) => project(item, '', depth + 1));
    if (typeof value === 'object') {
      const result = Object.create(null) as Record<string, unknown>;
      for (const [name, child] of Object.entries(value)) {
        // 数据驱动的键可能直接使用手机号、账号或 URL。
        if (!/^[a-z_][a-z0-9_-]{0,63}$/iu.test(name) || /\d{7}/u.test(name)) continue;
        result[name] = project(child, name, depth + 1);
      }
      return result;
    }
    if (publicField.test(key)) {
      if (typeof value === 'number' && Number.isSafeInteger(value) && Math.abs(value) < 1e10)
        return value;
      if (
        typeof value === 'string' &&
        /^[\p{L}\p{N} _()（）.-]{1,100}$/u.test(value) &&
        !/\d{11}/u.test(value.replaceAll(/[ .()-]/gu, '')) &&
        !/bearer|cookie|token|password|session|secret/iu.test(value)
      )
        return value;
    }
    return '[REDACTED]';
  }
  try {
    return JSON.stringify(project(JSON.parse(body), '', 0));
  } catch {
    return summary('unreadable');
  }
}

/** 只回收本功能新写入的常规文件，保留最近七天内最多 100 份、共 50 MiB。 */
async function pruneDiagnostics(directory: string): Promise<void> {
  const files = [];
  let bytes = 0;
  for await (const entry of await opendir(directory)) {
    if (!entry.isFile() || !managedFile.test(entry.name)) continue;
    const file = path.join(directory, entry.name);
    const stat = await lstat(file).catch(() => undefined);
    if (!stat?.isFile()) continue;
    files.push({ file, stat });
    bytes += stat.size;
  }
  files.sort((a, b) => a.stat.mtimeMs - b.stat.mtimeMs || a.file.localeCompare(b.file));
  const cutoff = Date.now() - 7 * 86_400_000;
  let count = files.length;
  for (const { file, stat } of files) {
    if (stat.mtimeMs >= cutoff && count <= 100 && bytes <= 50 * 1024 * 1024) break;
    // 并发清理或文件被替换时不能误删新内容。
    const current = await lstat(file).catch(() => undefined);
    if (current) {
      if (!current.isFile() || current.ino !== stat.ino || current.mtimeMs !== stat.mtimeMs)
        continue;
      await unlink(file).catch(() => undefined);
    }
    bytes -= stat.size;
    count--;
  }
}

/** 每次失败写独立的本地日志文件，权限仅授予运行用户。 */
export async function writePlatformResponseLog(
  dataRoot: string,
  taskId: string,
  provider: PlatformProviderKey,
  response: PlatformResponseDiagnostic,
): Promise<void> {
  const logs = path.join(dataRoot, 'logs');
  const directory = path.join(logs, 'platform-responses');
  for (const folder of [logs, directory]) {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    if (!(await lstat(folder)).isDirectory()) return;
  }
  await writeFile(
    path.join(directory, `platform-failure-${randomUUID()}.json`),
    JSON.stringify({
      taskId,
      provider,
      recordedAt: new Date().toISOString(),
      status: response.status,
      stage: response.stage,
      batchNumber: response.batchNumber,
      requestNumber: response.requestNumber,
      body: diagnosticBody(response.body),
    }) + '\n',
    { flag: 'wx', mode: 0o600 },
  );
  await pruneDiagnostics(directory).catch(() => undefined);
}
