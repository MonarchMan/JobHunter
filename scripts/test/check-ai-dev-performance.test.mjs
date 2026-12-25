import { expect, it } from 'vitest';
import { checkAiPerformance, revisitsPerStart } from '../check-ai-dev-performance.mjs';

/** 构造可区分单段和整段时间的合成冷启动样本。 */
function sample(name, page, thread) {
  return {
    name,
    page,
    thread,
    navigationToMessage: page + thread,
    ready: 3,
    startupToMessage: 3 + page + thread,
    prompts: 4,
  };
}

/** 预设重访全面提速，仅在专门的退化用例中改变热态指标。 */
function round(cold, page = cold.name === 'a' ? 8 : 6, thread = cold.name === 'a' ? 4 : 3) {
  return [
    cold,
    ...Array.from({ length: revisitsPerStart }, () => sample(cold.name + '-revisit', page, thread)),
  ];
}

it('分段最慢值来自不同次启动时仍独立比较端到端 P95', () => {
  const cold = [sample('a', 10, 1), sample('b', 8, 8), sample('b', 7, 7), sample('a', 1, 10)];
  const { passed, rows } = checkAiPerformance(
    cold.flatMap((item) => round(item)),
    2,
  );
  expect(rows).toContainEqual(
    expect.objectContaining({ key: 'navigationToMessage', a95: 11, b95: 16 }),
  );
  expect(passed).toBe(false);
});

it('冷首屏提速不能抵消切换持平、进程启动变慢或重访变慢', () => {
  const base = { ...sample('a', 20, 5), ready: 4, startupToMessage: 29 };
  const better = sample('b', 10, 4);
  const passes = (candidate) => checkAiPerformance([...round(base), ...candidate], 1).passed;
  expect(passes(round(better))).toBe(true);
  expect(passes(round(sample('b', 10, 5)))).toBe(false);
  expect(passes(round({ ...better, ready: 5, startupToMessage: 19 }))).toBe(false);
  expect(passes(round({ ...better, startupToMessage: 30 }))).toBe(false);
  expect(passes(round(better, 6, 5))).toBe(false);
  expect(passes(round(better, 9, 2))).toBe(false);
  expect(() => passes(round(better).slice(0, -1))).toThrow();
  expect(() => checkAiPerformance([base, better], 1)).toThrow();
});

it('最近秩在二十次采样时取第十九项，不丢弃测量失败或提前中断', () => {
  const samples = Array.from('abba'.repeat(10), (name, index) =>
    round(sample(name, index === 0 ? 100 : name === 'a' ? 10 : 9, name === 'a' ? 4 : 3)),
  ).flat();
  expect(checkAiPerformance(samples, 20).rows[0].a95).toBe(10);
  expect(() => checkAiPerformance(samples, 21)).toThrow();
  expect(() =>
    checkAiPerformance([...samples, { name: 'a-revisit', error: 'timeout' }], 20),
  ).toThrow();
  expect(() => checkAiPerformance([sample('a', NaN, 1)], 1)).toThrow();
  expect(() => checkAiPerformance([sample('b', 2, 3), sample('a', 4, 5)], 1)).toThrow();
  expect(() => checkAiPerformance([...samples, { name: 'a-revisit' }], 20)).toThrow();
  expect(() =>
    checkAiPerformance([sample('a', 10, 10), { ...sample('b', 9, 9), navigationToMessage: 8 }], 1),
  ).toThrow('端到端时间');
});
