import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const primary = ['page', 'thread', 'navigationToMessage'];
const metrics = [...primary, 'ready', 'startupToMessage', 'prompts'];
// 采集器与校验器使用相同的计划次数，整批漏掉重访也不能通过。
export const revisitsPerStart = 6;

/** 对单项实际观测按最近秩取分位数。端到端时间单独采集，不能相加两个 P95。 */
function percentile(samples, key, rank) {
  const sorted = samples.map((sample) => sample[key]).sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * rank) - 1];
}

/** 校验交替重启的完整记录。a 为基线，b 为候选，冷启动和同宿主重访独立统计。 */
export function checkAiPerformance(samples, pairs) {
  if (!Array.isArray(samples) || !Number.isSafeInteger(pairs) || pairs < 1)
    throw new Error('需要测量数组和计划对照组数');
  const cold = { a: [], b: [] };
  const hot = { a: [], b: [] };
  const counts = [];
  let index = 0;
  let previous;
  for (const sample of samples) {
    if (!sample || typeof sample.name !== 'string' || 'error' in sample)
      throw new Error('存在无效或失败样本');
    const revisit = previous && sample.name === previous + '-revisit';
    const required = revisit ? primary : metrics;
    if (required.some((key) => !Number.isFinite(sample[key]) || sample[key] < 0))
      throw new Error('缺失或无效的样本耗时');
    // 各段独立取整到毫秒，允许边界舍入误差。
    if (sample.navigationToMessage + 2 < sample.page + sample.thread)
      throw new Error('端到端时间未覆盖首屏与切换');
    if (revisit) {
      hot[previous].push(sample);
      counts[index - 1]++;
      continue;
    }
    // 1、每两组按 AB、BA 轮换，防止中断后只统计前几轮。
    if (sample.name !== 'abba'[index % 4]) throw new Error('冷启动顺序无效');
    if (sample.startupToMessage + 2 < sample.ready + sample.navigationToMessage)
      throw new Error('启动全程未覆盖服务就绪和导航');
    counts.push(0);
    cold[sample.name].push(sample);
    previous = sample.name;
    index++;
  }
  if (index !== pairs * 2) throw new Error('冷启动采样未完成或组数不符');
  if (counts.some((count) => count !== revisitsPerStart)) throw new Error('重访样本数与计划不符');

  // 2、同时要求进程就绪、启动全程与各项前台耗时改善。首次打开提示词独立列出。
  const summarize = (group, keys, prefix) =>
    keys.map((key) => ({
      key: prefix + key,
      a50: percentile(group.a, key, 0.5),
      b50: percentile(group.b, key, 0.5),
      a95: percentile(group.a, key, 0.95),
      b95: percentile(group.b, key, 0.95),
    }));
  const rows = summarize(cold, metrics, '');
  rows.push(...summarize(hot, primary, 'revisit.'));
  return { rows, passed: rows.every(({ key, a95, b95 }) => key === 'prompts' || b95 < a95) };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  // 多批采样按采集顺序传入，跨文件延续 ABBA 顺序。
  const [, , pairs, ...files] = process.argv;
  if (!files.length) throw new Error('用法 node scripts/check-ai-dev-performance.mjs 组数 文件...');
  const samples = [];
  for (const file of files) {
    const batch = JSON.parse(await readFile(file, 'utf8'));
    if (!Array.isArray(batch)) throw new Error('测量文件应为数组');
    samples.push(...batch);
  }
  const result = checkAiPerformance(samples, Number(pairs));
  console.table(result.rows);
  if (!result.passed) {
    console.error('进程启动、冷访问或同宿主重访 P95 未同时下降');
    process.exitCode = 1;
  }
}
