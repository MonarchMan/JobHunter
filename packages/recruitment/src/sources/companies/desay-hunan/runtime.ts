import { createProtocolRuntime } from '../../catalog/protocol-runtime.js';
import { companySourceMember } from './catalog.js';

export const companySourceRuntime = createProtocolRuntime(companySourceMember);
