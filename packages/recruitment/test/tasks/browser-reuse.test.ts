import { EventEmitter } from 'node:events';
import { chromium, type Browser, type BrowserContext } from 'playwright';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSourcePageClient } from '@jobhunter/recruitment/tasks/browser-source';
import type { SourcePageCollectionResponseShape } from '@jobhunter/recruitment/source-contracts';
import { resolveBrowserCollector } from '../../src/sources/browser-collectors.js';
import { collectJsonPages } from '../../src/sources/browser-json-collector.js';
import { collectDidiMoka } from '../../src/sources/companies/didi/browser.js';
import { collectMokaJobs } from '../../src/sources/shared/moka/browser.js';

/** 使用可观察的假浏览器验证进程与上下文所有权，不访问外部网站。 */
function fakeBrowser(): {
  browser: Browser;
  close: ReturnType<typeof vi.fn>;
  contexts: { close: ReturnType<typeof vi.fn> }[];
} {
  const events = new EventEmitter();
  let connected = true;
  const contexts: { close: ReturnType<typeof vi.fn> }[] = [];
  const browser = {
    on: events.on.bind(events),
    isConnected: () => connected,
    newContext: vi.fn(() => {
      const context = {
        close: vi.fn(() => Promise.resolve()),
        newPage: vi.fn(() =>
          Promise.resolve({
            goto: vi.fn(() => Promise.resolve()),
            url: () => 'https://example.com',
            content: () => Promise.resolve('<html></html>'),
          }),
        ),
      };
      contexts.push(context);
      return Promise.resolve(context);
    }),
    close: vi.fn(() => {
      connected = false;
      events.emit('disconnected');
      return Promise.resolve();
    }),
  };
  return { browser: browser as unknown as Browser, close: browser.close, contexts };
}

const request = {
  sourceKey: 'fixture',
  requestId: 'fixture',
  url: 'https://example.com',
  allowedHosts: ['example.com'],
  signal: new AbortController().signal,
  timeoutMs: 5000,
  maximumResponseBytes: 1024,
};
afterEach(() => vi.restoreAllMocks());

describe('Worker source browser ownership', () => {
  it('Moka 网页仅同轮同门户共享上下文，每个职位独立开页', async () => {
    const fake = fakeBrowser();
    vi.spyOn(chromium, 'launch').mockResolvedValue(fake.browser);
    const opened = vi.fn().mockImplementation(() =>
      Promise.resolve({
        url: () => 'https://example.com',
        goto: vi.fn().mockResolvedValue({ status: () => 405 }),
        on: vi.fn(),
        off: vi.fn(),
        close: vi.fn().mockResolvedValue(undefined),
      }),
    );
    vi.spyOn(fake.browser, 'newContext').mockImplementation(() => {
      const context = { close: vi.fn().mockResolvedValue(undefined), newPage: opened };
      fake.contexts.push(context);
      return Promise.resolve(context as unknown as BrowserContext);
    });
    const syncScope = new AsyncDisposableStack();
    const client = createSourcePageClient();
    try {
      for (const [portal, id] of [
        ['123', '1'],
        ['123', '2'],
        ['456', '3'],
      ] as const) {
        await expect(
          client.collect?.({
            ...request,
            syncScope,
            url: `https://example.com/social-recruitment/sample/${portal}/#/job/11223344-1234-4000-8000-12345678901${id}`,
            responseShape: 'moka-public-page',
            maximumPages: 1,
            listEndpointPath: '/api/outer/ats-apply/website/jobs/v2',
          }),
        ).rejects.toMatchObject({ category: 'access_blocked' });
      }
      expect(opened).toHaveBeenCalledTimes(3);
      expect(fake.contexts).toHaveLength(2);
      for (const context of fake.contexts) expect(context.close).not.toHaveBeenCalled();
    } finally {
      await syncScope.disposeAsync();
      await client.close();
    }
    for (const context of fake.contexts) expect(context.close).toHaveBeenCalledOnce();
  });
  it('公共 JSON、共享 ATS 和同站点列表及详情按协议分派', () => {
    expect(resolveBrowserCollector('ats-job-posts')).toBe(collectJsonPages);
    expect(resolveBrowserCollector('bilibili-intern')).toBe(collectJsonPages);
    expect(resolveBrowserCollector('moka-public-jobs')).toBe(collectMokaJobs);
    expect(resolveBrowserCollector('didi-moka')).toBe(collectDidiMoka);
    expect(resolveBrowserCollector('didi-moka-detail')).toBe(collectDidiMoka);
  });

  it.each(['unknown-protocol', 'toString', '__proto__'])(
    '启动前拒绝非法采集协议 %s',
    async (shape) => {
      const launch = vi.spyOn(chromium, 'launch').mockResolvedValue(fakeBrowser().browser);
      const client = createSourcePageClient();
      await expect(
        client.collect?.({
          ...request,
          maximumPages: 1,
          listEndpointPath: '/jobs',
          responseShape: shape as SourcePageCollectionResponseShape,
        }),
      ).rejects.toMatchObject({ category: 'invalid_config' });
      await client.close();
      expect(launch).not.toHaveBeenCalled();
    },
  );

  it('导航忽略取消时仍按整轮预算释放上下文', async () => {
    const fake = fakeBrowser();
    vi.spyOn(chromium, 'launch').mockResolvedValue(fake.browser);
    const original = fake.browser.newContext.bind(fake.browser);
    vi.spyOn(fake.browser, 'newContext').mockImplementationOnce(async () => {
      const context = await original();
      const page = await context.newPage();
      vi.spyOn(page, 'goto').mockReturnValueOnce(new Promise<never>(() => undefined));
      vi.spyOn(context, 'newPage').mockResolvedValue(page);
      return context;
    });
    const client = createSourcePageClient();
    await expect(client.snapshot({ ...request, timeoutMs: 30 })).rejects.toThrow('timed out');
    expect(fake.contexts[0]?.close).toHaveBeenCalledTimes(1);
    await client.close();
  });
  it('does not launch an unused client and releases context after navigation failure', async () => {
    const fake = fakeBrowser();
    const launch = vi.spyOn(chromium, 'launch').mockResolvedValue(fake.browser);
    await createSourcePageClient().close();
    expect(launch).not.toHaveBeenCalled();
    const original = fake.browser.newContext.bind(fake.browser);
    vi.spyOn(fake.browser, 'newContext').mockImplementationOnce(async () => {
      const context = await original();
      const page = await context.newPage();
      vi.spyOn(page, 'goto').mockRejectedValueOnce(new Error('navigation failed'));
      vi.spyOn(context, 'newPage').mockResolvedValue(page);
      return context;
    });
    const client = createSourcePageClient();
    await expect(client.snapshot(request)).rejects.toThrow();
    expect(fake.contexts[0]?.close).toHaveBeenCalledTimes(1);
    await client.snapshot(request);
    expect(launch).toHaveBeenCalledTimes(1);
    await client.close();
  });
  it('reuses one process for queued requests and closes isolated contexts', async () => {
    const fake = fakeBrowser();
    const launch = vi.spyOn(chromium, 'launch').mockResolvedValue(fake.browser);
    const client = createSourcePageClient();
    await Promise.all([
      client.snapshot(request),
      client.snapshot({ ...request, sourceKey: 'other' }),
    ]);
    expect(launch).toHaveBeenCalledTimes(1);
    expect(fake.contexts).toHaveLength(2);
    for (const context of fake.contexts) expect(context.close).toHaveBeenCalledTimes(1);
    expect(fake.close).not.toHaveBeenCalled();
    await Promise.all([client.close(), client.close()]);
    expect(fake.close).toHaveBeenCalledTimes(1);
    await expect(client.snapshot(request)).rejects.toThrow();
    expect(launch).toHaveBeenCalledTimes(1);
  });
  it('recovers from launch failure and rebuilds after disconnection', async () => {
    const first = fakeBrowser();
    const next = fakeBrowser();
    const launch = vi
      .spyOn(chromium, 'launch')
      .mockRejectedValueOnce(new Error('launch failed'))
      .mockResolvedValueOnce(first.browser)
      .mockResolvedValueOnce(next.browser);
    const client = createSourcePageClient();
    await expect(client.snapshot(request)).rejects.toThrow();
    await client.snapshot(request);
    await first.browser.close();
    await client.snapshot(request);
    expect(launch).toHaveBeenCalledTimes(3);
    await client.close();
    expect(next.close).toHaveBeenCalledTimes(1);
  });
  it('closes a browser whose launch completes during shutdown', async () => {
    const fake = fakeBrowser();
    let finish!: (browser: Browser) => void;
    vi.spyOn(chromium, 'launch').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const client = createSourcePageClient();
    const task = client.snapshot(request);
    const rejected = expect(task).rejects.toThrow();
    await vi.waitFor(() => {
      expect(finish).toBeTypeOf('function');
    });
    const closing = client.close();
    finish(fake.browser);
    await Promise.all([closing, rejected]);
    expect(fake.close).toHaveBeenCalledTimes(1);
    expect(fake.contexts).toHaveLength(0);
  });
});
