import { expect, it } from 'vitest';
import { formatTodayCost } from '../app/components/today-usage.js';
import { dashboardTaskAction } from '../src/shared/dashboard-task-action.js';

it('今日用量区分无请求和全部未定价，不对换算后的金额再次换汇', () => {
  expect(formatTodayCost(0, 'USD')).toBe('$0.00');
  expect(formatTodayCost(null, 'CNY')).toBe('—');
  expect(formatTodayCost(616_800, 'CNY')).toBe('¥0.62');
});

it('今日无异常时任务卡显示运行正常，有异常时只跳转当天的失败和警告', () => {
  expect(dashboardTaskAction(0)).toEqual({ type: 'all_good', message: '运行正常' });
  expect(dashboardTaskAction(2)).toMatchObject({
    type: 'handle_failures',
    count: 2,
    href: '/tasks?range=today&status=failed%2Cwarning',
  });
});
