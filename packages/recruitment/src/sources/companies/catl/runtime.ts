import { companySourceMember } from './catalog.js';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createCatlCampusAdapter } from './campus.js';
import { createCatlSocialAdapter } from './social.js';

/** 全球校招标题先列工作地点再列人数；社招标题只列工作地点，涵盖海外和多城市岗位。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    'catl.social': (registry) => {
      registry.register(createCatlSocialAdapter());
    },
    'catl.campus': (registry) => {
      registry.register(createCatlCampusAdapter());
    },
  },
};
