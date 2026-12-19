import type { WebDashboardNextAction } from './dashboard-contracts.js';

/** 任务卡和首页行动提示共用当天异常数与筛选地址，避免混用历史失败的根任务数。 */
export function dashboardTaskAction(
  count: number,
): Extract<WebDashboardNextAction, { type: 'handle_failures' | 'all_good' }> {
  return count > 0
    ? {
        type: 'handle_failures',
        message: `${String(count)} 个任务需要处理`,
        count,
        href: '/tasks?range=today&status=failed%2Cwarning',
      }
    : { type: 'all_good', message: '运行正常' };
}
