import { randomUUID } from 'node:crypto';
import { basename, extname } from 'node:path';
import { detectResumeMediaType } from '@jobhunter/user/media';
import { NodeResumeFileReader } from '@jobhunter/user/persistence/resume-file-reader';
import { chooseResumePath, prepareResumeDialog } from './project-folders.js';

const maximumBytes = 10 * 1024 * 1024;
const lifetimeMs = 5 * 60_000;
const maximumSnapshots = 4;
const reader = new NodeResumeFileReader();
const extensions = new Map([
  ['.pdf', 'application/pdf'],
  ['.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.png', 'image/png'],
]);

/** 选择和确认导入分两次调用，确认时只取内存快照，绝不重新打开原路径。 */
interface PickedResume {
  bytes: Uint8Array;
  importLocation: string;
}

const snapshots = new Map<
  string,
  { file: PickedResume; expiresAt: number; timer: NodeJS.Timeout }
>();
let picking = false;

/** 正在选择或读取文件时忽略重复预热，防止同时启动多个窗口。 */
export function prepareResumePicker(): void {
  if (!picking) prepareResumeDialog();
}

/** 同步取走快照，防止并发确认重复消费。即使定时清理延迟也严格检查有效期。 */
export function takePickedResume(id: string): PickedResume | undefined {
  const snapshot = snapshots.get(id);
  if (!snapshot) return undefined;
  snapshots.delete(id);
  clearTimeout(snapshot.timer);
  return Date.now() < snapshot.expiresAt ? snapshot.file : undefined;
}

/** 仅允许本机选择。浏览器在确认导入前只收到随机标识、文件名和大小。 */
export async function pickResumeFile(
  signal: AbortSignal,
): Promise<{ id: string; name: string; size: number } | null> {
  if (picking) throw new Error('已有简历选择窗口打开。');
  picking = true;
  try {
    // 1、系统窗口与文件读取的原始异常可能携带本地路径，不向外传递。
    const importLocation = await chooseResumePath(signal).catch(() => {
      throw new Error('无法打开简历选择窗口。');
    });
    if (!importLocation) return null;
    const expected = extensions.get(extname(importLocation).toLowerCase());
    if (!expected) throw new TypeError('请选择 PDF、DOCX、JPEG 或 PNG 简历。');
    let bytes: Uint8Array;
    try {
      signal.throwIfAborted();
      bytes = await reader.read(importLocation, maximumBytes);
      if (detectResumeMediaType(bytes, maximumBytes).mediaType !== expected)
        throw new TypeError('文件格式不匹配。');
    } catch {
      throw new TypeError('请检查简历是否可读、格式正确且不超过 10 MiB。');
    }
    if (signal.aborted) return null;

    // 2、允许不同标签页分别确认，超过容量时先释放最早一次选择。
    const oldest = snapshots.keys().next().value;
    if (snapshots.size >= maximumSnapshots && oldest) takePickedResume(oldest);
    const id = randomUUID();
    const timer = setTimeout(() => snapshots.delete(id), lifetimeMs);
    timer.unref();
    snapshots.set(id, {
      file: { bytes, importLocation },
      expiresAt: Date.now() + lifetimeMs,
      timer,
    });
    return { id, name: basename(importLocation), size: bytes.byteLength };
  } finally {
    picking = false;
  }
}
