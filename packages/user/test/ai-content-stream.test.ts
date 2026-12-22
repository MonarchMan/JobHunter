import { describe, expect, it } from 'vitest';
import { AiReplyContentStream } from '../src/ai/content-stream.js';

describe('AI 回复结构化正文增量', () => {
  it('跨分片解码正文、换行、引号和 Unicode，不暴露 JSON 包装', () => {
    const stream = new AiReplyContentStream();
    expect(stream.push('{"con')).toBeNull();
    expect(stream.push('tent":"你好\\n')).toBe('你好\n');
    expect(stream.push('世界\\u')).toBe('你好\n世界');
    expect(stream.push('0021\\')).toBe('你好\n世界!');
    expect(stream.push('"')).toBe('你好\n世界!"');
    expect(stream.push('"}')).toBeNull();
    expect(stream.push(' ')).toBeNull();
  });

  it('支持等价斜杠转义并等待不完整转义', () => {
    const stream = new AiReplyContentStream();
    expect(stream.push(' { "content" : "A\\')).toBe('A');
    expect(stream.push('/B')).toBe('A/B');
    expect(stream.push('"}')).toBeNull();
  });

  it('拒绝非法转义，最终结构校验仍决定正式消息', () => {
    const stream = new AiReplyContentStream();
    expect(() => stream.push('{"content":"\\x"}')).toThrow('Invalid JSON escape.');
  });
});
