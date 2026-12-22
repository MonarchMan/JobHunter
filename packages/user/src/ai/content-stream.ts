/** 从 ai_reply 的增量 JSON 中提取 content 正文；未完整的转义序列留到下一片继续解析。 */
export class AiReplyContentStream {
  #raw = '';
  #cursor: number | null = null;
  #content = '';
  #finished = false;

  /** 返回当前完整草稿；尚未进入正文或没有新增可显示字符时返回 null。 */
  public push(delta: string): string | null {
    if (this.#finished) return null;
    this.#raw += delta;
    if (this.#cursor === null) {
      const prefix = /"content"\s*:\s*"/u.exec(this.#raw);
      if (!prefix) return null;
      this.#cursor = prefix.index + prefix[0].length;
    }
    let changed = false;
    while (this.#cursor < this.#raw.length) {
      const character = this.#raw.charAt(this.#cursor);
      if (character === '"') {
        this.#finished = true;
        this.#cursor += 1;
        break;
      }
      if (character === '\\') {
        const escape = this.#raw[this.#cursor + 1];
        if (escape === undefined) break;
        if (escape === 'u') {
          const hexadecimal = this.#raw.slice(this.#cursor + 2, this.#cursor + 6);
          if (hexadecimal.length < 4) break;
          if (!/^[\da-fA-F]{4}$/u.test(hexadecimal))
            throw new TypeError('Invalid JSON Unicode escape.');
          this.#content += String.fromCharCode(Number.parseInt(hexadecimal, 16));
          this.#cursor += 6;
          changed = true;
          continue;
        }
        const decoded = {
          '"': '"',
          '\\': '\\',
          '/': '/',
          b: '\b',
          f: '\f',
          n: '\n',
          r: '\r',
          t: '\t',
        }[escape];
        if (decoded === undefined) throw new TypeError('Invalid JSON escape.');
        this.#content += decoded;
        this.#cursor += 2;
        changed = true;
        continue;
      }
      if (character.charCodeAt(0) < 0x20) throw new TypeError('Invalid JSON control character.');
      this.#content += character;
      this.#cursor += 1;
      changed = true;
    }
    return changed ? this.#content : null;
  }
}
