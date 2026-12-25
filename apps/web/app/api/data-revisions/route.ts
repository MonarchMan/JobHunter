import { setTimeout as delay } from 'node:timers/promises';
import { getSharedWebRuntime } from '../../../src/server/shared-web-runtime.js';

export const dynamic = 'force-dynamic';

/** 只发送分区计数。流式读取遵循反压，断开时取消正在等待的本机请求。 */
export async function GET(request: Request): Promise<Response> {
  const { revisions } = await getSharedWebRuntime();
  const controller = new AbortController();
  const signal = AbortSignal.any([request.signal, controller.signal]);
  const encoder = new TextEncoder();
  let cursor: string | undefined;
  let resumeAt = 0;
  const stream = new ReadableStream<Uint8Array>({
    async pull(output) {
      try {
        // 1、首帧和空闲后的变更立即发送。密集提交只取累计快照，避免逐次建立宿主连接。
        const remaining = resumeAt - performance.now();
        if (remaining > 0) await delay(remaining, undefined, { signal });
        const snapshot = await revisions(cursor, signal);
        if (signal.aborted) {
          output.close();
          return;
        }
        const next = snapshot.instanceId + '.' + String(snapshot.serial);
        // 2、只对变更帧限频。下一次仍从已发送的游标读取，期间的最后一次提交不会丢失。
        if (cursor && next !== cursor) resumeAt = performance.now() + 200;
        output.enqueue(
          encoder.encode(
            next === cursor ? ': heartbeat\n\n' : 'data: ' + JSON.stringify(snapshot) + '\n\n',
          ),
        );
        cursor = next;
      } catch {
        if (!controller.signal.aborted) output.close();
      }
    },
    cancel() {
      controller.abort();
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
