import type { AdapterRegistry } from '@jobhunter/recruitment/source-contracts';
import type { CompanySourceRuntime } from '../../catalog/runtime.js';
import { createLenovoCampusAdapter } from './campus.js';
import { campusProjects, companySourceMember } from './catalog.js';
import { createLenovoSocialAdapter } from './social.js';

/** 只读取匿名官网职位，不请求简历或投递接口。 */
export const companySourceRuntime: CompanySourceRuntime = {
  member: companySourceMember,
  adapters: {
    ...Object.fromEntries(
      campusProjects.map((project) => [
        project.key,
        (registry: AdapterRegistry) => {
          registry.register(createLenovoCampusAdapter(project));
        },
      ]),
    ),
    'lenovo.social': (registry) => {
      registry.register(createLenovoSocialAdapter());
    },
  },
};
