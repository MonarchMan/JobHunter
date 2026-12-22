import { readFileSync } from 'node:fs';

/** 仅加载业务模块指定的包内文件，消除平台换行和文件末尾换行对定义哈希的影响。 */
export function readPromptMarkdown(moduleUrl: string, name: string): string {
  if (!/^[a-z0-9-]+\.md$/u.test(name)) throw new TypeError('Invalid prompt filename.');
  // 在 Node 内解析，避免 Web 打包器将静态 new URL 识别为浏览器公开资源。
  const url = new URL('../../prompts/' + name, moduleUrl);
  const text = readFileSync(url, 'utf8').replace(/\r\n?/gu, '\n').replace(/\n$/u, '');
  if (!text.trim()) throw new TypeError('Agent prompt must not be empty.');
  return text;
}

/** 只替换模板原有的命名槽位；不二次解释输入中的占位符或替换字符。 */
export function renderPromptMarkdown(
  template: string,
  values: Readonly<Record<string, string>>,
): string {
  return template.replace(/\{\{(\w+)\}\}/gu, (_match, key: string) => {
    const value = values[key];
    if (!Object.hasOwn(values, key) || typeof value !== 'string')
      throw new TypeError('Unknown prompt placeholder: ' + key);
    return value;
  });
}
