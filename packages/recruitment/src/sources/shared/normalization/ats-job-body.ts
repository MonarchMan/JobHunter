import { convert } from 'html-to-text';

/** 新能源北森、大易可能以符号、空编号或“无”填满正文；有实质内容的一栏即足以保留。 */
export function isPlaceholderAtsBody(...fields: readonly (string | null | undefined)[]): boolean {
  return fields.every((field) => {
    const value = field ?? '';
    const text = /<\/?[a-z][^>]*>/iu.test(value) ? convert(value, { wordwrap: false }) : value;
    return text
      .normalize('NFKC')
      .replaceAll(/\p{Cf}/gu, '')
      .split(/\r?\n/u)
      .every((part) => {
        const line = part.trim();
        // 只认整行数字或只有序号的行。日期、数字范围、计量单位和“无经验要求”等仍是正文。
        return (
          /^[\p{P}\p{S}\s]*$/u.test(line) ||
          /^(?:无|暂无)[。.!！]?$/u.test(line) ||
          /^\d+[、.]?$/u.test(line)
        );
      });
  });
}
