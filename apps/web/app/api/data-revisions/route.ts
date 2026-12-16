import { getSharedWebRuntime } from '../../../src/server/web-queries.js';

export const dynamic = 'force-dynamic';

/** 只发送分区计数。流式读取遵循反压，断开时取消正在等待的本机请求。 */
export async function GET(request: Request): Promise<Response> {
  const { revisions } = await getSharedWebRuntime();
  const controller = new AbortController();
  const signal = AbortSignal.any([request.signal, controller.signal]);
  const encoder = new TextEncoder();
  let cursor: string | undefined;
  const stream = new ReadableStream<Uint8Array>({
    async pull(output) {
      try {
        const snapshot = await revisions(cursor, signal);
        if (signal.aborted) {
          output.close();
          return;
        }
        const next = snapshot.instanceId + '.' + String(snapshot.serial);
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
