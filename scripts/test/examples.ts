import { format } from 'node:util';
import { it } from 'vitest';

type CheckResult = void | Promise<void>;

/** 汇总无共享状态的表格样本，依赖生命周期钩子的用例应使用 it.each。 */
export function assertExamples<Row extends readonly unknown[]>(
  rows: readonly Row[],
): (name: string, check: (...args: [...Row]) => CheckResult, timeout?: number) => void;
export function assertExamples<Row>(
  rows: readonly Row[],
): (name: string, check: (row: Row) => CheckResult, timeout?: number) => void;
export function assertExamples(rows: readonly unknown[]): unknown {
  return (name: string, check: (...args: unknown[]) => CheckResult, timeout?: number): void => {
    const title = name.replace(/%[sdifjoOp#]|\$\w+/g, '…');
    it(
      title,
      async () => {
        const failures: Error[] = [];
        for (const [index, row] of rows.entries()) {
          const args: unknown[] = Array.isArray(row) ? row : [row];
          try {
            await check(...args);
          } catch (cause) {
            const label = /%[sdifjoO]/.test(name)
              ? format(name, ...args)
              : name.replace(/\$name\b/g, () => {
                  if (row && typeof row === 'object' && 'name' in row) return String(row.name);
                  return '';
                });
            failures.push(new Error(`样本 ${String(index + 1)}：${label}`, { cause }));
          }
        }
        if (failures.length) throw new AggregateError(failures, title);
      },
      timeout,
    );
  };
}
