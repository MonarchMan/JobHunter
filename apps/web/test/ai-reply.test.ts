import { expect, it } from 'vitest';
import { ModelClientError } from '@jobhunter/common/agent';
import { readReplyStream } from '../app/interview/reply-stream.js';
import { aiReplyFailure } from '../src/server/ai-reply-error.js';

const partial =
  'event: start\ndata: {"messageId":"a"}\n\nevent: draft\ndata: {"messageId":"a","text":"你好"}\n\n';

it('截断、格式错误和其他消息的终止事件均不能结束当前生成', async () => {
  for (const tail of [
    '',
    'event: draft\ndata: {\n\n',
    'event: complete\ndata: {"message":{"id":"b"}}\n\n',
  ]) {
    const drafts: string[] = [];
    await expect(
      readReplyStream(
        new Response(partial + tail),
        'session',
        () => undefined,
        (_, text) => drafts.push(text),
      ),
    ).rejects.toThrow('连接中断');
    expect(drafts).toEqual(['你好']);
  }
});

it('确认帧校验当前占位，仅接受已完成且版本更新的同一回复', async () => {
  const pending = {
    id: 'a',
    sessionId: 'session',
    role: 'assistant',
    content: '',
    sequence: 2,
    status: 'pending',
    createdAt: 8,
    updatedAt: 9,
  };
  const session = {
    id: 'session',
    title: '测试',
    promptId: 'role',
    projectId: null,
    pinnedAt: null,
    archivedAt: null,
    lastMessageAt: 8,
    createdAt: 1,
    updatedAt: 8,
  };
  const start = { messageId: 'a', receipt: { previousUpdatedAt: 1, session, messages: [pending] } };
  const finish = { ...pending, status: 'completed', updatedAt: 10, content: '正式正文' };
  const parse = (message: unknown): ReturnType<typeof readReplyStream> =>
    readReplyStream(
      new Response(
        `event: start\ndata: ${JSON.stringify(start)}\n\nevent: complete\ndata: ${JSON.stringify({ message })}\n\n`,
      ),
      'session',
      () => undefined,
      () => undefined,
    );
  await expect(parse(finish)).resolves.toEqual(finish);
  for (const invalid of [
    { ...finish, updatedAt: 9 },
    { ...finish, sessionId: 'elsewhere' },
    { ...finish, status: 'pending' },
    { ...finish, sequence: 3 },
  ]) {
    await expect(parse(invalid)).rejects.toThrow('连接中断');
  }
});

it('模型错误不透传上游诊断', () => {
  const failure = aiReplyFailure(new ModelClientError('invalid_auth', 'private upstream detail'));
  expect(failure.code).toBe('invalid_auth');
  expect(failure.message).not.toContain('private');
});
