/** 只接受当前消息的有序 SSE 帧。EOF 不能代替明确的完成或错误事件。 */
export async function readReplyStream(
  response: Response,
  start: (messageId: string) => Promise<void>,
  draft: (messageId: string, text: string) => void,
): Promise<void> {
  if (!response.body) throw new Error('浏览器无法读取流式回复。');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let messageId: string | undefined;
  const interrupted = new Error('回复连接中断，请核对会话中的生成结果。');
  try {
    // 1、按事件边界解析，UTF-8 和换行都可能跨网络分片。
    for (;;) {
      const part = await reader.read().catch(() => {
        throw interrupted;
      });
      if (part.done) throw interrupted;
      buffer = (buffer + decoder.decode(part.value, { stream: true })).replaceAll('\r\n', '\n');
      let boundary: number;
      while ((boundary = buffer.indexOf('\n\n')) !== -1) {
        const lines = buffer.slice(0, boundary).split('\n');
        buffer = buffer.slice(boundary + 2);
        const event = lines
          .find((line) => line.startsWith('event:'))
          ?.slice(6)
          .trim();
        const payload = lines
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n');
        if (!event && !payload) continue;
        let data: unknown;
        try {
          data = JSON.parse(payload);
        } catch {
          throw interrupted;
        }
        if (!data || typeof data !== 'object') throw interrupted;
        // 2、完成事件仅作终止信号，正式消息统一由调用方回读。
        if (event === 'complete') {
          if (
            messageId &&
            'message' in data &&
            data.message &&
            typeof data.message === 'object' &&
            'id' in data.message &&
            data.message.id === messageId
          )
            return;
          throw interrupted;
        }
        if (!('messageId' in data) || typeof data.messageId !== 'string' || !data.messageId)
          throw interrupted;
        if (event === 'start' && !messageId) {
          messageId = data.messageId;
          await start(messageId);
        } else if (
          messageId === data.messageId &&
          event === 'draft' &&
          'text' in data &&
          typeof data.text === 'string'
        ) {
          draft(messageId, data.text);
        } else if (
          messageId === data.messageId &&
          event === 'error' &&
          'message' in data &&
          typeof data.message === 'string'
        ) {
          throw new Error(data.message);
        } else throw interrupted;
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
