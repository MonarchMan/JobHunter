/** 脱敏错误文本中的凭据赋值，完整消费带引号及转义的值，避免残留 JSON 密钥片段。 */
export function redactCredentials(value: string, replacement = '[REDACTED]'): string {
  return (
    value
      // 头部可以包含认证方案、多个 Cookie 和折行续写，必须先整体处理。
      .replaceAll(
        /\b((?:proxy-)?authorization|(?:set-)?cookie)["']?[ \t]*[:=][^\r\n]*(?:\r?\n[ \t]+[^\r\n]*)*/gi,
        `$1=${replacement}`,
      )
      .replaceAll(/\bBearer\s+[^\s,;"']+/gi, `Bearer ${replacement}`)
      .replaceAll(
        /\b(api[-_ ]?key|(?:access[-_ ]?|refresh[-_ ]?)?token|password|cookie|authorization|secret)["']?\s*[:=]\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;]+)/gi,
        `$1=${replacement}`,
      )
  );
}
