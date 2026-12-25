import type { AiReplyReceipt } from '@jobhunter/user/ai/service';

type Message = AiReplyReceipt['messages'][number];
type Session = AiReplyReceipt['session'];

/** 仅供当前生成中的消息订阅，不持久化中间正文。 */
interface ReplyDraft {
  snapshot: () => { id: string; text: string } | null;
  subscribe: (listener: () => void) => () => void;
  update(id: string, text: string): void;
  clear(): void;
}

/** 一个会话最多有一个可见占位。离开时只更新累计正文，切回后直接读取最新一帧。 */
export function createReplyDraft(): ReplyDraft {
  let latest: { id: string; text: string } | null = null;
  let notify: (() => void) | undefined;
  let frame: number | undefined;
  let publishedAt = -Infinity;
  function cancelFrame(): void {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  }
  function publish(): void {
    frame = undefined;
    publishedAt = performance.now();
    notify?.();
  }
  return {
    snapshot: () => latest,
    subscribe(listener: () => void) {
      notify = listener;
      return () => {
        notify = undefined;
        cancelFrame();
      };
    },
    update(id: string, text: string) {
      latest = { id, text };
      if (!notify || frame !== undefined) return;
      // 正常间隔的首段和续段直接显示。网络积压导致的密集更新只提交最新正文。
      if (!document.hidden && performance.now() - publishedAt >= 16) publish();
      else frame = requestAnimationFrame(publish);
    },
    clear() {
      cancelFrame();
      publishedAt = -Infinity;
      if (!latest) return;
      latest = null;
      notify?.();
    },
  };
}

/** 校验同源 SSE 边界，不能用不完整的消息覆盖当前本地对话。 */
function fields(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** 识别整数时间及序号，排除隐式转换。 */
function natural(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** 验证客户端用于渲染和并发控制的消息字段。 */
function isMessage(value: unknown, sessionId: string): value is Message {
  const row = fields(value);
  return (
    !!row &&
    typeof row.id === 'string' &&
    row.id.length > 0 &&
    row.sessionId === sessionId &&
    (row.role === 'user' || row.role === 'assistant') &&
    typeof row.content === 'string' &&
    natural(row.sequence) &&
    row.sequence > 0 &&
    natural(row.createdAt) &&
    natural(row.updatedAt) &&
    (row.status === 'pending' ||
      row.status === 'completed' ||
      row.status === 'failed' ||
      row.status === 'cancelled')
  );
}

/** 验证当前会话的身份、版本和用于工作区索引的字段。 */
function isSession(value: unknown, sessionId: string): value is Session {
  const row = fields(value);
  return (
    !!row &&
    row.id === sessionId &&
    typeof row.title === 'string' &&
    typeof row.promptId === 'string' &&
    (row.projectId === null || typeof row.projectId === 'string') &&
    natural(row.createdAt) &&
    natural(row.updatedAt) &&
    [row.pinnedAt, row.archivedAt, row.lastMessageAt].every(
      (item) => item === null || natural(item),
    )
  );
}

/** 验证尾部消息连续，最后一条必须是当前生成的助手占位。 */
function isReceipt(value: unknown, sessionId: string, messageId: string): value is AiReplyReceipt {
  const row = fields(value);
  if (
    !row ||
    !isSession(row.session, sessionId) ||
    !(row.previousUpdatedAt === null || natural(row.previousUpdatedAt)) ||
    !Array.isArray(row.messages) ||
    row.messages.length < 1 ||
    row.messages.length > 3
  )
    return false;
  const messages: readonly unknown[] = row.messages;
  if (
    !messages.every((item, index) => {
      const previous = messages[index - 1];
      return (
        isMessage(item, sessionId) &&
        (!index || (isMessage(previous, sessionId) && previous.sequence + 1 === item.sequence))
      );
    })
  )
    return false;
  const last = messages.at(-1);
  return (
    isMessage(last, sessionId) &&
    last.id === messageId &&
    last.role === 'assistant' &&
    last.status === 'pending'
  );
}

/** 只接受当前消息的有序 SSE 帧。EOF 不能代替明确的完成或错误事件。 */
export async function readReplyStream(
  response: Response,
  sessionId: string,
  start: (receipt: AiReplyReceipt | null) => void,
  draft: (messageId: string, text: string) => void,
): Promise<Message> {
  if (!response.body) throw new Error('浏览器无法读取流式回复。');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let messageId: string | undefined;
  let pending: Message | undefined;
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
        const frame = fields(data);
        if (!frame) throw interrupted;
        // 2、正式消息必须属于当前占位，且版本比开始帧中的占位更新。
        if (event === 'complete') {
          const message = frame.message;
          if (
            messageId &&
            isMessage(message, sessionId) &&
            message.id === messageId &&
            message.role === 'assistant' &&
            message.status === 'completed' &&
            message.content.trim() &&
            (!pending ||
              (message.sequence === pending.sequence && message.updatedAt > pending.updatedAt))
          )
            return message;
          throw interrupted;
        }
        if (typeof frame.messageId !== 'string' || !frame.messageId) throw interrupted;
        if (event === 'start' && !messageId) {
          messageId = frame.messageId;
          const receipt = frame.receipt;
          // 旧开始帧仍可读取，正式收尾由客户端走核对路径。
          if (receipt === undefined) start(null);
          else if (isReceipt(receipt, sessionId, messageId)) {
            pending = receipt.messages.at(-1);
            start(receipt);
          } else throw interrupted;
        } else if (
          messageId === frame.messageId &&
          event === 'draft' &&
          typeof frame.text === 'string'
        ) {
          draft(messageId, frame.text);
        } else if (
          messageId === frame.messageId &&
          event === 'error' &&
          typeof frame.message === 'string'
        ) {
          throw new Error(frame.message);
        } else throw interrupted;
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
