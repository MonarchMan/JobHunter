import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createYmtcAdapter } from './adapter.js';

/** 长江存储的采集实现与其纯公司目录绑定，仅在执行宿主注册。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'ymtc.intern': (registry) => {
      registry.register(createYmtcAdapter('intern'));
    },
    'ymtc.campus': (registry) => {
      registry.register(createYmtcAdapter('campus'));
    },
    'ymtc.social': (registry) => {
      registry.register(createYmtcAdapter('social'));
    },
  },
};
