import type { ReactElement } from 'react';
import { SectionLoading } from '../components/layout/section-loading.js';

/** 设置路由的轻量首屏，具体区块由页面独立输出。 */
export default function Loading(): ReactElement {
  return <SectionLoading label="正在加载设置" />;
}
