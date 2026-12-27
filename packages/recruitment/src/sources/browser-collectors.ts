import {
  SourceError,
  type SourceJsonResponseShape,
  type SourcePageCollectionResponseShape,
} from '@jobhunter/recruitment/source-contracts';
import { collectCmccJobs } from './companies/cmcc/browser.js';
import { collectCxtcCampus } from './companies/cxtc/browser.js';
import { collectDidiMoka } from './companies/didi/browser.js';
import { collectDjiPages } from './companies/dji/browser.js';
import { collectEspressifJobs } from './companies/espressif/browser.js';
import { collectIcbcJobs } from './companies/icbc/browser.js';
import { collectJcetSap } from './companies/jcet/browser.js';
import { collectKuaishouPages } from './companies/kuaishou/browser.js';
import { collectWanxiangJobs } from './companies/wanxiang/browser.js';
import type { BrowserCollector } from './shared/browser/collector.js';
import { collectJsonPages } from './browser-json-collector.js';
import { isBrowserJsonShape } from './catalog/browser-json.js';
import { collectMokaJobs } from './shared/moka/browser.js';
import { readMokaPublicPage } from './shared/moka/public-page.js';
import { collectXymCampus } from './shared/official-portal/xym-campus-page.js';

/** 非 JSON 重放协议必须提供专用驱动，编译时核对遗漏及重复注册。 */
const collectors = {
  'dji-moka': collectDjiPages,
  'espressif-jobs': collectEspressifJobs,
  'icbc-jobs': collectIcbcJobs,
  'moka-public-jobs': collectMokaJobs,
  'jcet-sap': collectJcetSap,
  'moka-public-page': readMokaPublicPage,
  'cmcc-jobs': collectCmccJobs,
  'cxtc-campus': collectCxtcCampus,
  '51job-campus-project': collectXymCampus,
  'wanxiang-jobs': collectWanxiangJobs,
  'didi-moka': collectDidiMoka,
  'didi-moka-detail': collectDidiMoka,
  'kuaishou-jobs': collectKuaishouPages,
} satisfies Record<
  Exclude<SourcePageCollectionResponseShape, SourceJsonResponseShape>,
  BrowserCollector
>;

/** 在启动浏览器前拒绝未知键，专用驱动不经过通用请求监听器。 */
export function resolveBrowserCollector(
  shape: SourcePageCollectionResponseShape,
): BrowserCollector {
  if (typeof shape === 'string') {
    if (isBrowserJsonShape(shape)) return collectJsonPages;
    if (Object.hasOwn(collectors, shape)) return collectors[shape];
  }
  throw new SourceError('invalid_config', '未注册的浏览器采集协议。');
}
