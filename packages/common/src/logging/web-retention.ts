import { lstat, opendir, unlink } from 'node:fs/promises';
import { join } from 'node:path';

/** 只有 ESRCH 能确认进程已退出，权限不足或 PID 复用时保守保留。 */
function exited(pid: number): boolean {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

/** 只回收本应用产生的 Web 日志。并发清理已移除的文件视为成功。 */
export async function pruneWebLogs(directory: string, maxBytes = 256 * 1024 * 1024): Promise<void> {
  if (!(await lstat(directory)).isDirectory()) return;
  const cutoff = Date.now() - 14 * 86400000;
  const candidates = [];
  let total = 0;
  for await (const entry of await opendir(directory)) {
    const match =
      /^web-([1-9]\d*)-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.log(?:\.\d+)?$/u.exec(
        entry.name,
      );
    if (!match || !entry.isFile()) continue;
    const file = join(directory, entry.name);
    try {
      const stat = await lstat(file);
      if (!stat.isFile()) continue;
      total += stat.size;
      const pid = Number(match[1]);
      if (exited(pid)) candidates.push({ file, pid, stat });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  // 先删过期文件，再按最早修改时间回收超额部分，活跃文件计入预算。
  candidates.sort((a, b) => a.stat.mtimeMs - b.stat.mtimeMs);
  for (const { file, pid, stat } of candidates) {
    if (stat.mtimeMs >= cutoff && total <= maxBytes) break;
    try {
      const current = await lstat(file);
      if (
        !current.isFile() ||
        current.ino !== stat.ino ||
        current.mtimeMs !== stat.mtimeMs ||
        !exited(pid)
      )
        continue;
      await unlink(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    total -= stat.size;
  }
}
