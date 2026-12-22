import { AiReplyConflictError } from '@jobhunter/user/ai/service';
import { aiReplyFailure } from '../../../../../src/server/ai-reply-error.js';
import { z } from 'zod';
import { getWebContainer } from '../../../../../src/server/container.js';
import { verifyMutationRequest } from '../../../../../src/server/csrf.js';
import { dataResponse, forbiddenResponse } from '../../../../../src/server/http.js';
import { interviewErrorResponse } from '../../../../../src/server/interview-http.js';

interface Context {
  params: Promise<{ id: string }>;
}
/** 会话读取不触发模型调用。 */
export async function GET(_request: Request, context: Context): Promise<Response> {
  try {
    return dataResponse(
      (await getWebContainer()).services.aiSessions.detail((await context.params).id),
    );
  } catch (error) {
    return interviewErrorResponse(error, _request);
  }
}
/** 保存用户消息并在当前请求内生成回复；流式模式通过同一响应推送瞬时草稿。 */
export async function POST(request: Request, context: Context): Promise<Response> {
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  try {
    const streamOption = z.boolean().default(false);
    const body = z
      .union([
        z.object({ content: z.string(), stream: streamOption }).strict(),
        z
          .object({
            retryMessageId: z.string().min(1),
            expectedUpdatedAt: z.number().int(),
            stream: streamOption,
          })
          .strict(),
      ])
      .parse(await request.json());
    const { services } = await getWebContainer();
    const sessionId = (await context.params).id;
    // 1、客户端声明 SSE 能力，当前偏好由服务端在每次发送时读取。
    const stream = body.stream && services.settings.get().aiConversations.streamOutput;
    const reply =
      'retryMessageId' in body
        ? services.aiSessions.retry(sessionId, body.retryMessageId, body.expectedUpdatedAt)
        : services.aiSessions.send(sessionId, body.content);
    // 2、占位已经提交，失败时也返回消息身份，便于复用同一回答重试。
    if (!stream) {
      try {
        return dataResponse(
          await services.aiReplies.generate({ reply, signal: request.signal, stream: false }),
        );
      } catch (error) {
        const { status, ...failure } = aiReplyFailure(error);
        return Response.json({ error: { ...failure, messageId: reply.id } }, { status });
      }
    }
    const controller = new AbortController();
    const signal = AbortSignal.any([request.signal, controller.signal]);
    const encoder = new TextEncoder();
    let closed = false;
    let draft = '';
    let published = '';
    let draftTimer: ReturnType<typeof setTimeout> | undefined;
    const responseStream = new ReadableStream<Uint8Array>({
      start(output) {
        const emit = (event: string, value: unknown): void => {
          if (closed || signal.aborted) return;
          output.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(value)}\n\n`));
        };
        const flushDraft = (): void => {
          if (draftTimer !== undefined) clearTimeout(draftTimer);
          draftTimer = undefined;
          if (draft && draft !== published) {
            published = draft;
            emit('draft', { messageId: reply.id, text: draft });
          }
        };
        emit('start', { messageId: reply.id });
        void services.aiReplies
          .generate({
            reply,
            signal,
            stream: true,
            onDraft: (text) => {
              draft = text;
              draftTimer ??= setTimeout(flushDraft, 50);
            },
          })
          .then((message) => {
            flushDraft();
            emit('complete', { message });
          })
          .catch((error: unknown) => {
            if (draftTimer !== undefined) clearTimeout(draftTimer);
            emit('error', {
              messageId: reply.id,
              ...aiReplyFailure(error),
            });
          })
          .finally(() => {
            if (!closed) {
              closed = true;
              output.close();
            }
          });
      },
      cancel() {
        closed = true;
        if (draftTimer !== undefined) clearTimeout(draftTimer);
        controller.abort();
      },
    });
    return new Response(responseStream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store, no-transform',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (error) {
    if (error instanceof AiReplyConflictError) {
      const { status, ...failure } = aiReplyFailure(error);
      return Response.json({ error: failure }, { status });
    }
    return interviewErrorResponse(error, request);
  }
}
/** 覆盖当前回答，不自动重写已经生成的后续回复。 */
export async function PATCH(request: Request, context: Context): Promise<Response> {
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  try {
    const body = z
      .object({ messageId: z.string(), content: z.string(), expectedUpdatedAt: z.number().int() })
      .strict()
      .parse(await request.json());
    const container = await getWebContainer();
    container.services.aiSessions.edit(
      (await context.params).id,
      body.messageId,
      body.content,
      body.expectedUpdatedAt,
    );
    container.services.aiReplies.cancelSession((await context.params).id);
    return dataResponse({ saved: true });
  } catch (error) {
    return interviewErrorResponse(error, request);
  }
}
/** 删除会话解除账本关联，不删除模型调用统计。 */
export async function DELETE(request: Request, context: Context): Promise<Response> {
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  try {
    const container = await getWebContainer();
    const sessionId = (await context.params).id;
    container.services.aiSessions.delete(sessionId);
    container.services.aiReplies.cancelSession(sessionId);
    return dataResponse({ deleted: true });
  } catch (error) {
    return interviewErrorResponse(error, request);
  }
}
