import { AiReplyConflictError, createAiSessionSchema } from '@jobhunter/user/ai/service';
import type { AiSessionService } from '@jobhunter/user/ai/service';
import { aiReplyFailure } from '../../../../../src/server/ai-reply-error.js';
import { z } from 'zod';
import { sessionError } from '../../../../../src/server/ai-session-error.js';
import { getSessionServices } from '../../../../../src/server/ai-session-http.js';
import { verifyMutationRequest } from '../../../../../src/server/csrf.js';
import { dataResponse, forbiddenResponse } from '../../../../../src/server/http.js';

interface Context {
  params: Promise<{ id: string }>;
}
/** 会话读取不触发模型调用。 */
export async function GET(_request: Request, context: Context): Promise<Response> {
  try {
    const params = new URL(_request.url).searchParams;
    const service = (await getSessionServices()).aiSessions;
    const id = (await context.params).id;
    if (params.has('export')) {
      const { session, messages } = service.detail(id);
      return new Response(
        [
          '# ' + session.title,
          ...messages.map((m) => '## ' + (m.role === 'user' ? '我' : 'AI') + '\n\n' + m.content),
        ].join('\n\n'),
        {
          headers: {
            'Content-Type': 'text/markdown; charset=utf-8',
            'Content-Disposition': 'attachment; filename="conversation.md"',
          },
        },
      );
    }
    return dataResponse(
      service.detail(
        id,
        z.coerce
          .number()
          .int()
          .positive()
          .parse(params.get('before') ?? Number.MAX_SAFE_INTEGER),
      ),
    );
  } catch (error) {
    return sessionError(error, _request);
  }
}
/** 保存用户消息并在当前请求内生成回复；流式模式通过同一响应推送瞬时草稿。 */
export async function POST(request: Request, context: Context): Promise<Response> {
  const startedAt = performance.now();
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  try {
    const streamOption = z.boolean().default(false);
    const body = z
      .union([
        z
          .object({
            content: z.string(),
            create: createAiSessionSchema.optional(),
            stream: streamOption,
          })
          .strict(),
        z
          .object({
            retryMessageId: z.string().min(1),
            expectedUpdatedAt: z.number().int(),
            stream: streamOption,
          })
          .strict(),
      ])
      .parse(await request.json());
    const services = await getSessionServices();
    const aiReplies = await services.replies();
    const sessionId = (await context.params).id;
    // 1、客户端声明 SSE 能力，当前偏好由服务端在每次发送时读取。
    const stream = body.stream && services.settings.get().aiConversations.streamOutput;
    const timing = { startedAt, operation: 'retryMessageId' in body ? 'retry' : 'send' } as const;
    const reserve = (): ReturnType<AiSessionService['send']> =>
      'retryMessageId' in body
        ? services.aiSessions.retry(sessionId, body.retryMessageId, body.expectedUpdatedAt)
        : body.create
          ? services.aiSessions.start(sessionId, body.create, body.content, (promptId) => {
              services.aiPrompts.systemPrompt(promptId);
            })
          : services.aiSessions.send(sessionId, body.content);
    // 2、占位已经提交，失败时也返回消息身份，便于复用同一回答重试。
    if (!stream) {
      const reply = reserve();
      try {
        return dataResponse(
          await aiReplies.generate({
            reply,
            request: timing,
            signal: request.signal,
            stream: false,
          }),
        );
      } catch (error) {
        const { status, ...failure } = aiReplyFailure(error);
        return Response.json({ error: { ...failure, messageId: reply.id } }, { status });
      }
    }
    const { reply, receipt } = services.aiSessions.prepareReply(sessionId, reserve);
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
        emit('start', { messageId: reply.id, receipt });
        void aiReplies
          .generate({
            reply,
            request: timing,
            signal,
            stream: true,
            onDraft: (text) => {
              draft = text;
              // 3、首段正文立即发送，积累的后续片段再合并为低频增量。
              if (!published && text.trim()) flushDraft();
              else if (published) draftTimer ??= setTimeout(flushDraft, 50);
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
    return sessionError(error, request);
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
    const services = await getSessionServices();
    const aiReplies = await services.replies();
    const message = services.aiSessions.edit(
      (await context.params).id,
      body.messageId,
      body.content,
      body.expectedUpdatedAt,
    );
    aiReplies.cancelSession((await context.params).id);
    return dataResponse(message);
  } catch (error) {
    return sessionError(error, request);
  }
}
/** 删除会话解除账本关联，不删除模型调用统计。 */
export async function DELETE(request: Request, context: Context): Promise<Response> {
  if (!verifyMutationRequest(request)) return forbiddenResponse();
  try {
    const services = await getSessionServices();
    const aiReplies = await services.replies();
    const sessionId = (await context.params).id;
    services.aiSessions.delete(sessionId);
    aiReplies.cancelSession(sessionId);
    return dataResponse({ deleted: true });
  } catch (error) {
    return sessionError(error, request);
  }
}
