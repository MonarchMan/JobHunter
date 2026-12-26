import { afterEach, describe, expect, it, vi } from 'vitest';
import { NodeResumeFileReader } from '@jobhunter/user/persistence/resume-file-reader';
import { chooseResumePath } from '../src/server/project-folders.js';
import { pickResumeFile, takePickedResume } from '../src/server/resume-picker.js';

// 只模拟操作系统及文件读取边界，不打开真实窗口，也不读取本机简历。
vi.mock('../src/server/project-folders.js', () => ({ chooseResumePath: vi.fn() }));
const choose = vi.mocked(chooseResumePath);
const location = '/private/简历.PDF';
const pdf = new TextEncoder().encode('%PDF-1.7');

describe('本机简历选择', () => {
  afterEach(() => {
    choose.mockReset();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('只向浏览器提供文件名、大小和一次性标识，确认时不再读取原文件', async () => {
    choose.mockResolvedValue(location);
    const read = vi.spyOn(NodeResumeFileReader.prototype, 'read').mockResolvedValue(pdf);
    const selected = await pickResumeFile(new AbortController().signal);
    const id = selected?.id ?? '';
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
    expect(selected).toEqual({ id, name: '简历.PDF', size: pdf.byteLength });
    expect(read).toHaveBeenCalledWith(location, 10 * 1024 * 1024);
    expect(takePickedResume(location)).toBeUndefined();
    expect(takePickedResume(id)).toEqual({ bytes: pdf, importLocation: location });
    expect(takePickedResume(id)).toBeUndefined();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('同一时间只打开一个窗口，取消后不读文件并可重新选择', async () => {
    const picker = Promise.withResolvers<string | null>();
    choose.mockReturnValueOnce(picker.promise).mockResolvedValue(null);
    const read = vi.spyOn(NodeResumeFileReader.prototype, 'read').mockResolvedValue(pdf);
    const { signal } = new AbortController();
    const first = pickResumeFile(signal);
    await expect(pickResumeFile(signal)).rejects.toThrow('已有简历选择窗口打开');
    expect(choose).toHaveBeenCalledTimes(1);
    picker.resolve(null);
    await expect(first).resolves.toBeNull();
    await expect(pickResumeFile(signal)).resolves.toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it('拒绝假扩展名和超限文件，不将原路径带入错误信息', async () => {
    const { signal } = new AbortController();
    choose.mockRejectedValueOnce(new Error(location)).mockResolvedValue(location);
    vi.spyOn(NodeResumeFileReader.prototype, 'read')
      .mockRejectedValueOnce(new Error(location))
      .mockResolvedValueOnce(new TextEncoder().encode('plain text'))
      .mockResolvedValueOnce(new Uint8Array(10 * 1024 * 1024 + 1));
    await expect(pickResumeFile(signal)).rejects.toThrow('无法打开简历选择窗口。');
    for (let attempt = 0; attempt < 3; attempt++) {
      await expect(pickResumeFile(signal)).rejects.toThrow(
        '请检查简历是否可读、格式正确且不超过 10 MiB。',
      );
    }
  });

  it('限制未确认的快照数量，五分钟后即使计时器尚未执行也拒绝导入', async () => {
    vi.useFakeTimers();
    choose.mockResolvedValue(location);
    vi.spyOn(NodeResumeFileReader.prototype, 'read').mockResolvedValue(pdf);
    const ids: string[] = [];
    for (let index = 0; index < 5; index++) {
      const picked = await pickResumeFile(new AbortController().signal);
      if (picked) ids.push(picked.id);
    }
    expect(new Set(ids).size).toBe(5);
    expect(takePickedResume(ids[0] ?? '')).toBeUndefined();
    expect(takePickedResume(ids[1] ?? '')).toBeDefined();
    vi.setSystemTime(Date.now() + 300_000);
    expect(takePickedResume(ids[2] ?? '')).toBeUndefined();
    vi.runAllTimers();
    for (const id of ids) expect(takePickedResume(id)).toBeUndefined();
  });
});
