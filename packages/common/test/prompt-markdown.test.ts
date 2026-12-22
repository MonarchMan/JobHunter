import { describe, expect, it } from 'vitest';
import { readPromptMarkdown, renderPromptMarkdown } from '../src/agent/prompt-markdown.js';

describe('只读 Markdown 提示词', () => {
  it('只允许包内的 Markdown 文件名', () => {
    expect(() => readPromptMarkdown(import.meta.url, '../example.md')).toThrow(
      'Invalid prompt filename',
    );
  });

  it('重复槽位使用同一个值，不把新插入的文本当作模板', () => {
    expect(renderPromptMarkdown('{{a}}/{{a}}/{{b}}', { a: '{{b}}', b: '$&' })).toBe(
      '{{b}}/{{b}}/$&',
    );
  });

  it('拒绝拼错或继承自原型的槽位，避免把无效提示词提交给模型', () => {
    expect(() => renderPromptMarkdown('{{unknown}}', {})).toThrow('Unknown prompt placeholder');
    expect(() => renderPromptMarkdown('{{constructor}}', {})).toThrow('Unknown prompt placeholder');
  });
});
