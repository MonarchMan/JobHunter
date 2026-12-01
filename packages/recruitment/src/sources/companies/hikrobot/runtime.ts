import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { companySourceMember } from './catalog.js';
import { createHikrobotCampusAdapter, createHikrobotSocialAdapter } from './adapter.js';

/** 海康机器人的采集运行时，仅在执行宿主加载。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'hikrobot.intern': (registry) => {
      registry.register(createHikrobotCampusAdapter('intern'));
    },
    'hikrobot.intern.social': (registry) => {
      registry.register(createHikrobotSocialAdapter('intern'));
    },
    'hikrobot.campus': (registry) => {
      registry.register(createHikrobotCampusAdapter('campus'));
    },
    'hikrobot.social': (registry) => {
      registry.register(createHikrobotSocialAdapter('social'));
    },
  },
};
