import { convert, type DomNode } from 'html-to-text';

/** 复用已有 HTML 解析库，以指定元素读取 DOM；未匹配时禁止回退到整页。 */
export function select(html: string, selector: string): DomNode[] {
  const result: DomNode[] = [];
  convert(html, {
    baseElements: { selectors: [selector], returnDomByDefault: false },
    selectors: [{ selector, format: 'capture' }],
    formatters: {
      capture: (element) => {
        result.push(element);
      },
    },
  });
  return result;
}

/** 遍历指定元素，不将 HTML 注释中的演示职位或脚本当作页面内容。 */
export function descendants(element: DomNode, name: string): DomNode[] {
  return element.children.flatMap((child) =>
    child.type === 'tag'
      ? [...(child.name === name ? [child] : []), ...descendants(child, name)]
      : [],
  );
}

/** 提取已解析节点的纯文本，保留正文段落与换行。 */
export function text(element: DomNode): string {
  if (element.type === 'text') return element.data ?? '';
  if (element.type !== 'tag') return '';
  if (element.name === 'br') return '\n';
  const body = element.children.map(text).join('');
  return ['p', 'div', 'li'].includes(element.name ?? '') ? `${body}\n` : body;
}

/** 属性来自 HTML 边界，显式检查类型后才用于路径或类别校验。 */
export function attribute(element: DomNode, key: string): string | null {
  const value: unknown = (element.attribs as Record<string, unknown> | undefined)?.[key];
  return typeof value === 'string' ? value : null;
}
