import type { z } from 'zod';
import { jobEvidenceSchema } from './job-understanding.js';

const anchor = jobEvidenceSchema.shape.quote;

/** 模型只能从一个职位字段中指定首尾，不能提交自行改写的正文。 */
export const evidenceRangeSchema = jobEvidenceSchema.omit({ quote: true }).extend({
  prefix: anchor,
  suffix: anchor,
});

/** 等长替换斜杠变体与网页不换行空格，保留连续空白和原文下标。 */
function comparable(value: string): string {
  return value.replaceAll(/[\\/／＼]/gu, '/').replaceAll('\u00a0', ' ');
}

/** 查找唯一合法范围。返回原文或可用于纠正的安全原因，不在错误中包含输入内容。 */
export function locateJobEvidence(
  source: string | null,
  range: z.infer<typeof evidenceRangeSchema>,
): { quote: string } | { issue: string; hint: string } {
  if (!source) return { issue: '字段为空', hint: '请改用有依据的字段或删除该事实' };
  const text = comparable(source);
  const prefix = comparable(range.prefix);
  const suffix = comparable(range.suffix);
  let start = text.indexOf(prefix);
  if (start < 0) return { issue: '前缀未找到', hint: '请将 prefix 换成原文短词' };
  let end = text.indexOf(suffix);
  if (end < 0) return { issue: '后缀未找到', hint: '请将 suffix 换成原文短词' };

  // 1、逐个起点检查所有合法终点，不能用最近一次命中掩盖歧义。
  let quote: string | undefined;
  let ordered = false;
  const same = prefix === suffix;
  const ambiguous = {
    issue: '匹配到多个范围',
    hint: '请把相邻限定词和原词合为唯一短语，首尾都填该短语',
  };
  while (start >= 0) {
    // 起点单调递增，尚未越过的终点可复用，避免重复扫描长正文。
    if (same) end = start;
    else if (end < start + prefix.length) end = text.indexOf(suffix, start + prefix.length);
    if (end < 0) break;
    ordered = true;
    const limit = start + 240 - suffix.length;
    if (end <= limit) {
      if (quote !== undefined) return ambiguous;
      // 2、相同首尾只指向同一次出现，不允许跨两处相同词语拼接。
      if (!same) {
        const next = text.indexOf(suffix, end + 1);
        if (next >= 0 && next <= limit) return ambiguous;
      }
      quote = source.slice(start, end + suffix.length);
    }
    start = text.indexOf(prefix, start + 1);
  }
  if (quote !== undefined) return { quote };
  return ordered
    ? { issue: '范围超过 240 字符', hint: '请缩短引用' }
    : { issue: '首尾顺序错误或重叠', hint: '请改用同一个唯一短词' };
}
