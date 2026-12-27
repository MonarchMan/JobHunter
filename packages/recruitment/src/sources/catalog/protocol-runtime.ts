import { createBeisenCompanyRuntime } from '../shared/beisen/runtime.js';
import { createDayeeRuntime } from '../shared/dayee/runtime.js';
import { createFeishuCompanyRuntime } from '../shared/feishu/runtime.js';
import { createMokaCardCompanyRuntime } from '../shared/moka/cards.js';
import { createMokaCompanyRuntime } from '../shared/moka/runtime.js';
import { createMokaJobsRuntime } from '../shared/moka/adapter.js';
import { createXymCampusRuntime } from '../shared/official-portal/xym.js';
import type { CompanySourceMember } from './industry-package.js';
import type { CompanySourceRuntime } from './runtime.js';

/** 按纯声明静态选择标准协议。项目对应关系只在执行端转成查询表。 */
export function createProtocolRuntime(member: CompanySourceMember): CompanySourceRuntime {
  const protocol = member.protocol;
  if (!protocol) throw new TypeError(`Missing company protocol: ${member.key}`);
  switch (protocol.kind) {
    case 'beisen':
      return createBeisenCompanyRuntime(member);
    case 'dayee':
      return createDayeeRuntime(member);
    case 'feishu':
      return createFeishuCompanyRuntime(member);
    case 'moka':
      return createMokaCompanyRuntime(member, protocol.employer);
    case 'moka-card':
      return createMokaCardCompanyRuntime(member, undefined, protocol.employer);
    case 'moka-jobs':
      return createMokaJobsRuntime(member);
    case 'xym':
      return createXymCampusRuntime(member, protocol.ctmId);
  }
}
