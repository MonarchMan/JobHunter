import type { Reporter } from '@playwright/test/reporter';
import { rm } from 'node:fs/promises';
import path from 'node:path';

/** 在 Playwright 停止夹具服务后，只删除本轮的构建目录。 */
export default class CleanupReporter implements Reporter {
  private readonly buildDirectory?: string;

  /** 使用本轮夹具标识定位构建目录，限制标识为 UUID。 */
  constructor({ runId }: { runId?: string }) {
    if (runId && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(runId)) {
      this.buildDirectory = path.join(
        import.meta.dirname,
        '../..',
        `.next-browser-fixture-${runId}`,
      );
    }
  }

  /** 等待文件删除完成，避免测试命令结束后留下构建产物。 */
  async onExit(): Promise<void> {
    if (this.buildDirectory) {
      await rm(this.buildDirectory, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}
