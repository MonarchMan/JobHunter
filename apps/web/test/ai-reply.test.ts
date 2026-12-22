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
        () => Promise.resolve(),
        (_, text) => drafts.push(text),
      ),
    ).rejects.toThrow('连接中断');
    expect(drafts).toEqual(['你好']);
  }
});

it('模型错误不透传上游诊断', () => {
  const failure = aiReplyFailure(new ModelClientError('invalid_auth', 'private upstream detail'));
  expect(failure.code).toBe('invalid_auth');
  expect(failure.message).not.toContain('private');
});
