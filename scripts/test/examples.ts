import { format } from 'node:util';
import { it } from 'vitest';

type CheckResult = void | Promise<void>;
type ResetExample = () => CheckResult;

/** 同一行为的表格样本仍独立断言；有共享夹具时，在样本间显式恢复状态。 */
export function assertExamples<Row extends readonly unknown[]>(
  rows: readonly Row[],
  reset?: ResetExample,
): (name: string, check: (...args: [...Row]) => CheckResult, timeout?: number) => void;
export function assertExamples<Row>(
  rows: readonly Row[],
  reset?: ResetExample,
): (name: string, check: (row: Row) => CheckResult, timeout?: number) => void;
export function assertExamples(rows: readonly unknown[], reset?: ResetExample): unknown {
  return (name: string, check: (...args: unknown[]) => CheckResult, timeout?: number): void => {
    const title = name.replace(/%[sdifjoOp#]|\$\w+/g, '…');
    it(
      title,
      async () => {
        const failures: Error[] = [];
        for (const [index, row] of rows.entries()) {
          if (index > 0 && reset) await reset();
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
